import { createHash } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { householdIdOf } from '../households/household-of.js';
import { alreadyImportedMessage, liveImport } from './earlier-import.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { StatementImportPipeline } from './pipeline/import-pipeline.js';
import {
  statementImportWithResult,
  toStatementImportResponse,
} from './statement-import-response.js';

export const MAX_FILES_PER_UPLOAD = 5;
export const MAX_FILE_BYTES = 10 * 1024 * 1024;

/** Finished imports keep their status card this long. */
const COMPLETED_VISIBLE_FOR_MS = 24 * 60 * 60 * 1000;

/** The part of an uploaded file the service needs (a Multer file fits). */
export interface UploadedStatementFile {
  originalname: string;
  mimetype: string;
  size: number;
  buffer: Buffer;
}

function isPdf(file: UploadedStatementFile): boolean {
  return file.buffer.subarray(0, 5).toString('latin1') === '%PDF-';
}

function sha256(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex');
}

/**
 * Statement Imports of a Household: accepting uploads, starting their
 * background processing and reporting their status and result. Every
 * operation is scoped to the requester's Household; another Household's
 * import is a 404.
 */
@Injectable()
export class StatementImportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly pipeline: StatementImportPipeline,
  ) {}

  /**
   * Pipeline steps 1–4 happen here, before an import starts: quota (ticket
   * 10), grouping of images (ticket 09), duplicate file by hash (ticket 03)
   * and password-protected PDFs (ticket 08). Each PDF becomes its own import.
   */
  async create(userId: string, files: UploadedStatementFile[] | undefined) {
    const uploads = files ?? [];
    if (uploads.length === 0) {
      throw new BadRequestException('Elegí el PDF del resumen que querés importar.');
    }
    if (uploads.length > MAX_FILES_PER_UPLOAD) {
      throw new BadRequestException(`Podés importar hasta ${MAX_FILES_PER_UPLOAD} archivos a la vez.`);
    }
    for (const file of uploads) {
      if (!isPdf(file)) {
        throw new BadRequestException(`"${file.originalname}" no es un PDF. Subí el resumen en PDF.`);
      }
      if (file.size > MAX_FILE_BYTES) {
        throw new BadRequestException(`"${file.originalname}" pesa más de 10 MB.`);
      }
    }

    const householdId = await householdIdOf(this.prisma, userId);
    const hashes = await this.refuseDuplicateFiles(householdId, uploads);
    const created = [];
    for (const [index, file] of uploads.entries()) {
      const statementImport = await this.prisma.statementImport.create({
        data: {
          householdId,
          startedByUserId: userId,
          kind: 'PDF',
          fileName: file.originalname.slice(0, 255),
          fileHash: hashes[index],
        },
        select: { id: true, status: true },
      });
      // The bytes live only in memory for the extraction (ADR 0008).
      this.pipeline.start(
        { importId: statementImport.id, householdId, startedByUserId: userId },
        { kind: 'PDF', data: file.buffer },
      );
      created.push(statementImport);
    }
    return created;
  }

  /**
   * Pipeline step 3: a file the Household already imported (and didn't undo)
   * is refused before any extractor call. Returns each upload's hash.
   */
  private async refuseDuplicateFiles(householdId: string, uploads: UploadedStatementFile[]): Promise<string[]> {
    const hashes = uploads.map((file) => sha256(file.buffer));
    if (new Set(hashes).size < hashes.length) {
      throw new BadRequestException('Elegiste el mismo archivo dos veces.');
    }
    const earlier = await this.prisma.statementImport.findFirst({
      where: { householdId, fileHash: { in: hashes }, ...liveImport },
      orderBy: { createdAt: 'asc' },
      select: { status: true, createdAt: true },
    });
    if (earlier) throw new ConflictException(alreadyImportedMessage(earlier));
    return hashes;
  }

  /**
   * Imports to show as status cards: not finished yet, failed, or completed
   * in the last 24 hours; never undone or dismissed ones. Newest first.
   */
  async findActive(userId: string) {
    const householdId = await householdIdOf(this.prisma, userId);
    const imports = await this.prisma.statementImport.findMany({
      where: {
        householdId,
        undoneAt: null,
        dismissedAt: null,
        OR: [
          { status: { not: 'COMPLETED' } },
          { finishedAt: { gte: new Date(Date.now() - COMPLETED_VISIBLE_FOR_MS) } },
        ],
      },
      orderBy: { createdAt: 'desc' },
      ...statementImportWithResult,
    });
    return imports.map(toStatementImportResponse);
  }

  /** The Household's most recent imports, newest first. */
  async findRecent(userId: string) {
    const householdId = await householdIdOf(this.prisma, userId);
    const imports = await this.prisma.statementImport.findMany({
      where: { householdId },
      orderBy: { createdAt: 'desc' },
      take: 50,
      ...statementImportWithResult,
    });
    return imports.map(toStatementImportResponse);
  }

  async findOne(userId: string, id: string) {
    const householdId = await householdIdOf(this.prisma, userId);
    const statementImport = await this.prisma.statementImport.findFirst({
      where: { id, householdId },
      ...statementImportWithResult,
    });
    if (!statementImport) throw new NotFoundException();
    return toStatementImportResponse(statementImport);
  }

  /**
   * Undoes a whole import (spec, `DELETE /api/statement-imports/:id`): its
   * Expenses, Statement Lines and the Upcoming Installments it created go;
   * those it consumed are PENDING again. Card Accounts, Cards, Cardholders
   * and Merchant Rules stay. The import is kept, marked undone, so it still
   * counts against the monthly quota but no longer blocks re-importing its
   * file or Statement.
   */
  async undo(userId: string, id: string): Promise<void> {
    const householdId = await householdIdOf(this.prisma, userId);
    await this.prisma.$transaction(async (tx) => {
      const statementImport = await tx.statementImport.findFirst({
        where: { id, householdId },
        select: { status: true, undoneAt: true },
      });
      if (!statementImport) throw new NotFoundException();
      if (statementImport.undoneAt) {
        throw new ConflictException('Esta importación ya se deshizo.');
      }
      if (statementImport.status !== 'COMPLETED' && statementImport.status !== 'READY_FOR_REVIEW') {
        throw new ConflictException('Esta importación no cargó gastos: no hay nada que deshacer.');
      }

      await tx.statementLine.deleteMany({ where: { statementImportId: id } });
      await tx.expense.deleteMany({ where: { statementImportId: id } });
      await tx.upcomingInstallment.deleteMany({ where: { sourceStatementImportId: id } });
      await tx.upcomingInstallment.updateMany({
        where: { consumedByStatementImportId: id },
        data: { status: 'PENDING', consumedByStatementImportId: null },
      });
      await tx.statementImport.update({ where: { id }, data: { undoneAt: new Date() } });
    });
  }

  /** Hides a finished import's status card. */
  async dismiss(userId: string, id: string): Promise<void> {
    const householdId = await householdIdOf(this.prisma, userId);
    const statementImport = await this.prisma.statementImport.findFirst({
      where: { id, householdId },
      select: { status: true },
    });
    if (!statementImport) throw new NotFoundException();
    if (statementImport.status !== 'COMPLETED' && statementImport.status !== 'FAILED') {
      throw new ConflictException('Esta importación todavía no terminó.');
    }
    await this.prisma.statementImport.update({ where: { id }, data: { dismissedAt: new Date() } });
  }
}
