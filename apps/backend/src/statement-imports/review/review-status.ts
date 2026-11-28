import type { PrismaExecutor } from '../../households/household-of.js';

/**
 * Whether an import still needs the User: any of its Expenses is Pending
 * Review, or a possible duplicate of a hand-entered Expense is unresolved.
 */
export async function needsReview(db: PrismaExecutor, statementImportId: string): Promise<boolean> {
  const [pending, duplicates] = await Promise.all([
    db.expense.count({ where: { statementImportId, pendingReview: true } }),
    db.possibleDuplicate.count({ where: { statementImportId } }),
  ]);
  return pending + duplicates > 0;
}

/**
 * Completes an import in review once nothing needs review any more, whether
 * it was reviewed on the review screen or edited one by one in the list.
 */
export async function completeIfReviewed(db: PrismaExecutor, statementImportId: string): Promise<void> {
  if (await needsReview(db, statementImportId)) return;
  await db.statementImport.updateMany({
    where: { id: statementImportId, status: 'READY_FOR_REVIEW' },
    data: { status: 'COMPLETED' },
  });
}
