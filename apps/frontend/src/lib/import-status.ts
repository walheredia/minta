import type { StatementImport } from "@/lib/statement-imports"

type ImportState = Pick<StatementImport, "status" | "undoneAt">

/*
 * What can be done with a Statement Import in each status. These mirror the
 * backend's `apps/backend/src/statement-imports/import-status.ts`; keep them
 * in step.
 */

/** Still being read. */
export function isProcessing({ status }: Pick<ImportState, "status">): boolean {
  return status === "PROCESSING"
}

/** Waiting for the User's PDF password. */
export function isWaitingForPassword({ status }: Pick<ImportState, "status">): boolean {
  return status === "NEEDS_PASSWORD"
}

/** Recorded Expenses that aren't undone yet. */
export function canUndo({ status, undoneAt }: ImportState): boolean {
  return undoneAt === null && (status === "COMPLETED" || status === "READY_FOR_REVIEW")
}

/** Has Pending Review Expenses or unresolved possible duplicates. */
export function canReview({ status, undoneAt }: ImportState): boolean {
  return undoneAt === null && status === "READY_FOR_REVIEW"
}

/** Finished, one way or another: its status card can be dismissed. */
export function canDismiss({ status }: Pick<ImportState, "status">): boolean {
  return status === "COMPLETED" || status === "FAILED"
}

/** Failed: the User may upload its file again. */
export function canRetry({ status }: Pick<ImportState, "status">): boolean {
  return status === "FAILED"
}
