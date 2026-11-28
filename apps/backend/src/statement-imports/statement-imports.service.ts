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
import { alreadyImportedMessage, liveImport } from './earlier-import.js';
import { LockedPdfs } from './locked-pdfs.js';
import { openPdf } from './pdf-decryption.js';
import type { ImportContext } from './pipeline/import-context.js';
import { StatementImportQuota } from './import-quota.js';
import { StatementImportPipeline } from './pipeline/import-pipeline.js';
import { undoBlockedByLaterBilling, undoInstallments } from './pipeline/installments-step.js';
import { restoreReplacedExpenses } from './review/review-duplicates.js';
import {
  statementImportWithResult,
  toStatementImportResponse,
} from './statement-import-response.js';
import { groupUploads, type UploadedStatementFile, type UploadGroup } from './upload-groups.js';

export const WRONG_PASSWORD = 'La contraseña no es correcta. Probá otra vez.';
/** Failure of an import whose encrypted PDF is no longer held in memory. */
export const PASSWORD_PDF_GONE =
  'Pasó mucho tiempo sin la contraseña y no guardamos el PDF. Subilo otra vez.';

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
  private readonly logger = new Logger(StatementImportsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly pipeline: StatementImportPipeline,
    private readonly lockedPdfs: LockedPdfs,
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
      // Encrypted PDFs are opened with the empty password first; only those
      // it doesn't open wait for the User's (ticket 08).
      let source = group.source;
      let locked: Buffer | null = null;
      if (source.kind === 'PDF') {
        const opened = openPdf(source.data);
        if (opened.status === 'OPEN') source = { kind: 'PDF', data: opened.data };
        else locked = source.data;
      }

      const statementImport = await this.prisma.statementImport.create({
        data: {
          householdId,
          startedByUserId: userId,
          kind: group.source.kind,
          fileName: group.fileName,
          imageCount: group.imageCount,
          fileHash: group.fileHash,
          status: locked ? 'NEEDS_PASSWORD' : 'PROCESSING',
        },
        select: { id: true, status: true },
      });
      const context = { importId: statementImport.id, householdId, startedByUserId: userId };
      // The bytes live only in memory for the extraction (ADR 0008). Each
      // import runs in the background, in parallel with the others.
      if (locked) {
        this.lockedPdfs.hold(context, locked, () => void this.giveUpWaiting(context));
      } else {
        this.pipeline.start(context, source);
      }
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

  /**
   * Undoes a whole import (spec, `DELETE /api/statement-imports/:id`): its
   * Expenses, Statement Lines and the Upcoming Installments it created go;
   * those it consumed are PENDING again; hand-entered Expenses its review
   * replaced come back. Card Accounts, Cards, Cardholders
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

      const blocked = await undoBlockedByLaterBilling(tx, id);
      if (blocked) throw new ConflictException(blocked);

      await tx.statementLine.deleteMany({ where: { statementImportId: id } });
      await tx.expense.deleteMany({ where: { statementImportId: id } });
      await undoInstallments(tx, id);
      await restoreReplacedExpenses(tx, id);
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
