import { createHash } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { householdIdOf } from '../households/household-of.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { LockedPdfs } from './locked-pdfs.js';
import { openPdf } from './pdf-decryption.js';
import type { ImportContext } from './pipeline/import-context.js';
import { StatementImportPipeline } from './pipeline/import-pipeline.js';
import {
  statementImportWithResult,
  toStatementImportResponse,
} from './statement-import-response.js';

export const MAX_FILES_PER_UPLOAD = 5;
export const MAX_FILE_BYTES = 10 * 1024 * 1024;

export const WRONG_PASSWORD = 'La contraseña no es correcta. Probá otra vez.';
/** Failure of an import whose encrypted PDF is no longer held in memory. */
export const PASSWORD_PDF_GONE =
  'Pasó mucho tiempo sin la contraseña y no guardamos el PDF. Subilo otra vez.';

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
  private readonly logger = new Logger(StatementImportsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly pipeline: StatementImportPipeline,
    private readonly lockedPdfs: LockedPdfs,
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
    const created = [];
    for (const file of uploads) {
      // Encrypted PDFs are opened with the empty password first; only those
      // it doesn't open wait for the User's (ticket 08).
      const opened = openPdf(file.buffer);
      const statementImport = await this.prisma.statementImport.create({
        data: {
          householdId,
          startedByUserId: userId,
          kind: 'PDF',
          fileName: file.originalname.slice(0, 255),
          fileHash: sha256(file.buffer),
          status: opened.status === 'OPEN' ? 'PROCESSING' : 'NEEDS_PASSWORD',
        },
        select: { id: true, status: true },
      });
      const context = { importId: statementImport.id, householdId, startedByUserId: userId };
      // The bytes live only in memory for the extraction (ADR 0008).
      if (opened.status === 'OPEN') {
        this.pipeline.start(context, { kind: 'PDF', data: opened.data });
      } else {
        this.lockedPdfs.hold(context, file.buffer, () => void this.giveUpWaiting(context));
      }
      created.push(statementImport);
    }
    return created;
  }

  /**
   * Opens an import's encrypted PDF with the User's password and resumes it.
   * The password is only used here, in memory: never stored or logged.
   */
  async submitPassword(userId: string, id: string, password: string) {
    const householdId = await householdIdOf(this.prisma, userId);
    const statementImport = await this.prisma.statementImport.findFirst({
      where: { id, householdId },
      select: { status: true },
    });
    if (!statementImport) throw new NotFoundException();
    if (statementImport.status !== 'NEEDS_PASSWORD') {
      throw new ConflictException('Esta importación no está esperando una contraseña.');
    }

    const locked = this.lockedPdfs.peek(id);
    if (!locked) {
      await this.failWaiting(id);
      throw new ConflictException(PASSWORD_PDF_GONE);
    }
    const opened = openPdf(locked.pdf, password);
    if (opened.status !== 'OPEN') throw new UnprocessableEntityException(WRONG_PASSWORD);

    // Released in the same tick it was opened, so a second request finds no PDF.
    this.lockedPdfs.release(id);
    const resumed = await this.prisma.statementImport.updateMany({
      where: { id, status: 'NEEDS_PASSWORD' },
      data: { status: 'PROCESSING' },
    });
    if (resumed.count === 0) {
      throw new ConflictException('Esta importación no está esperando una contraseña.');
    }
    this.pipeline.start(locked.context, { kind: 'PDF', data: opened.data });
    return { id, status: 'PROCESSING' as const };
  }

  /** An import whose password never came fails once its PDF is let go. */
  private async giveUpWaiting(context: ImportContext): Promise<void> {
    await this.failWaiting(context.importId).catch((error: unknown) => {
      this.logger.error(`Could not fail Statement Import ${context.importId} after waiting`, error);
    });
  }

  private async failWaiting(id: string): Promise<void> {
    await this.prisma.statementImport.updateMany({
      where: { id, status: 'NEEDS_PASSWORD' },
      data: {
        status: 'FAILED',
        failureReason: PASSWORD_PDF_GONE,
        failureCountsAgainstQuota: false,
        finishedAt: new Date(),
      },
    });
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
