import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { householdIdOf } from '../households/household-of.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { alreadyImportedMessage, liveImport } from './earlier-import.js';
import { StatementImportQuota } from './import-quota.js';
import { StatementImportPipeline } from './pipeline/import-pipeline.js';
import { undoInstallments } from './pipeline/installments-step.js';
import {
  statementImportWithResult,
  toStatementImportResponse,
} from './statement-import-response.js';
import { groupUploads, type UploadedStatementFile, type UploadGroup } from './upload-groups.js';

/** Finished imports keep their status card this long. */
const COMPLETED_VISIBLE_FOR_MS = 24 * 60 * 60 * 1000;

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
    private readonly quota: StatementImportQuota,
  ) {}

  /**
   * Pipeline steps 1–4 happen here, before an import starts: quota (ticket
   * 10), grouping of images (ticket 09), duplicate file by hash (ticket 03)
   * and password-protected PDFs (ticket 08). Each PDF becomes its own import;
   * the screenshots of the upload form one more (upload-groups.ts).
   */
  async create(userId: string, files: UploadedStatementFile[] | undefined) {
    const groups = groupUploads(files);

    const householdId = await householdIdOf(this.prisma, userId);
    // The whole batch must fit in what's left: one per PDF import, one per image.
    await this.quota.assertAvailable(householdId, {
      pdf: groups.filter((group) => group.source.kind === 'PDF').length,
      images: groups.reduce(
        (total, group) => total + (group.source.kind === 'IMAGES' ? group.imageCount : 0),
        0,
      ),
    });
    await this.refuseDuplicateFiles(householdId, groups);
    const created = [];
    for (const group of groups) {
      const statementImport = await this.prisma.statementImport.create({
        data: {
          householdId,
          startedByUserId: userId,
          kind: group.source.kind,
          fileName: group.fileName,
          imageCount: group.imageCount,
          fileHash: group.fileHash,
        },
        select: { id: true, status: true },
      });
      // The bytes live only in memory for the extraction (ADR 0008). Each
      // import runs in the background, in parallel with the others.
      this.pipeline.start(
        { importId: statementImport.id, householdId, startedByUserId: userId },
        group.source,
      );
      created.push(statementImport);
    }
    return created;
  }

  /**
   * Pipeline step 3: a file the Household already imported (and didn't undo)
   * is refused before any extractor call, as is the same file twice in one
   * upload.
   */
  private async refuseDuplicateFiles(householdId: string, groups: UploadGroup[]): Promise<void> {
    const hashes = groups.map((group) => group.fileHash);
    if (new Set(hashes).size < hashes.length) {
      throw new BadRequestException('Elegiste el mismo archivo dos veces.');
    }
    const earlier = await this.prisma.statementImport.findFirst({
      where: { householdId, fileHash: { in: hashes }, ...liveImport },
      orderBy: { createdAt: 'asc' },
      select: { status: true, createdAt: true },
    });
    if (earlier) throw new ConflictException(alreadyImportedMessage(earlier));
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
      await undoInstallments(tx, id);
      await tx.statementImport.update({ where: { id }, data: { undoneAt: new Date() } });
    });
  }

  /** `{ pdf, images, resetsOn }`: what the Household spent of this month's quota. */
  async quotaUsage(userId: string) {
    return this.quota.usage(await householdIdOf(this.prisma, userId));
  }

  /**
   * Re-running a FAILED import needs its file, which is never kept (ADR
   * 0008): the answer is always a 409 and the UI re-opens the picker.
   */
  async retry(userId: string, id: string): Promise<never> {
    const householdId = await householdIdOf(this.prisma, userId);
    const statementImport = await this.prisma.statementImport.findFirst({
      where: { id, householdId },
      select: { status: true },
    });
    if (!statementImport) throw new NotFoundException();
    if (statementImport.status !== 'FAILED') {
      throw new ConflictException('Esta importación no falló.');
    }
    throw new ConflictException('No guardamos el archivo: volvé a subir el resumen.');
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
