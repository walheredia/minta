import type { StatementImportStatus } from '../generated/prisma/client.js';

/** The part of an import its status predicates read. */
interface ImportState {
  status: StatementImportStatus;
  undoneAt: Date | null;
}

/*
 * What can be done with a Statement Import in each status. The frontend
 * mirrors these in `apps/frontend/src/lib/import-status.ts`; keep them in step.
 */

/** Waiting for the User's PDF password. */
export function isWaitingForPassword({ status }: Pick<ImportState, 'status'>): boolean {
  return status === 'NEEDS_PASSWORD';
}

/** Recorded Expenses that aren't undone yet. */
export function canUndo({ status, undoneAt }: ImportState): boolean {
  return undoneAt === null && (status === 'COMPLETED' || status === 'READY_FOR_REVIEW');
}

/** Has Pending Review Expenses or unresolved possible duplicates. */
export function canReview({ status, undoneAt }: ImportState): boolean {
  return undoneAt === null && status === 'READY_FOR_REVIEW';
}

/** Finished, one way or another: its status card can be dismissed. */
export function canDismiss({ status }: Pick<ImportState, 'status'>): boolean {
  return status === 'COMPLETED' || status === 'FAILED';
}

/** Failed: the User may upload its file again. */
export function canRetry({ status }: Pick<ImportState, 'status'>): boolean {
  return status === 'FAILED';
}
