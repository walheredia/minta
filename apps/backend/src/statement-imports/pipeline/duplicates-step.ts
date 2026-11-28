import type { Prisma } from '../../generated/prisma/client.js';
import type { ImportContext } from './import-context.js';

/** How far apart an imported and a hand-entered Expense may be dated and still look like one spend. */
const WINDOW_MS = 3 * 24 * 60 * 60 * 1000;

/**
 * Pipeline step 11 (possible duplicates): pairs every Expense this import
 * recorded with each hand-entered Expense of the Household that has the same
 * amount and Currency and is dated within ±3 days. The pairs keep the import
 * in review until the User keeps the imported one or both.
 */
export async function flagPossibleDuplicates(tx: Prisma.TransactionClient, context: ImportContext): Promise<void> {
  const imported = await tx.expense.findMany({
    where: { statementImportId: context.importId },
    select: { id: true, amount: true, currency: true, occurredAt: true },
  });
  if (imported.length === 0) return;

  const times = imported.map((expense) => expense.occurredAt.getTime());
  const manual = await tx.expense.findMany({
    where: {
      householdId: context.householdId,
      statementImportId: null,
      amount: { in: [...new Set(imported.map((expense) => expense.amount.toString()))] },
      occurredAt: { gte: new Date(Math.min(...times) - WINDOW_MS), lte: new Date(Math.max(...times) + WINDOW_MS) },
    },
    select: { id: true, amount: true, currency: true, occurredAt: true },
  });
  if (manual.length === 0) return;

  const pairs = imported.flatMap((importedExpense) =>
    manual
      .filter(
        (manualExpense) =>
          manualExpense.currency === importedExpense.currency &&
          manualExpense.amount.equals(importedExpense.amount) &&
          Math.abs(manualExpense.occurredAt.getTime() - importedExpense.occurredAt.getTime()) <= WINDOW_MS,
      )
      .map((manualExpense) => ({
        statementImportId: context.importId,
        importedExpenseId: importedExpense.id,
        manualExpenseId: manualExpense.id,
      })),
  );
  if (pairs.length > 0) await tx.possibleDuplicate.createMany({ data: pairs });
}
