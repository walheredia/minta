import type { PrismaExecutor } from '../../households/household-of.js';

/**
 * Completes an import in review once none of its Expenses is Pending Review
 * any more, whether they were reviewed on the review screen or edited one by
 * one in the list. Ticket 07 adds unresolved duplicate candidates to what
 * keeps an import in review.
 */
export async function completeIfReviewed(db: PrismaExecutor, statementImportId: string): Promise<void> {
  const pending = await db.expense.count({ where: { statementImportId, pendingReview: true } });
  if (pending > 0) return;
  await db.statementImport.updateMany({
    where: { id: statementImportId, status: 'READY_FOR_REVIEW' },
    data: { status: 'COMPLETED' },
  });
}
