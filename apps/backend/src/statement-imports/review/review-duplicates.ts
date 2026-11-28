import { BadRequestException } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client.js';
import { displayName } from '../../households/display-name.js';
import type { ReviewImportDto } from './review-import.schema.js';
import { completeIfReviewed } from './review-status.js';

const categorySelect = { select: { id: true, name: true } } as const;

const sideSelect = {
  id: true,
  amount: true,
  currency: true,
  occurredAt: true,
  detail: true,
  systemCategory: categorySelect,
  householdCategory: categorySelect,
} satisfies Prisma.ExpenseSelect;

/** What the review needs of an import's unresolved possible duplicates. */
export const possibleDuplicatesInclude = {
  include: {
    importedExpense: { select: sideSelect },
    manualExpense: { select: { ...sideSelect, user: { select: { id: true, name: true, email: true } } } },
  },
} satisfies Prisma.PossibleDuplicateDefaultArgs;

type PossibleDuplicateWithSides = Prisma.PossibleDuplicateGetPayload<typeof possibleDuplicatesInclude>;
type Side = PossibleDuplicateWithSides['importedExpense'];

function toSide(expense: Side) {
  return {
    id: expense.id,
    amount: expense.amount.toString(),
    currency: expense.currency,
    occurredAt: expense.occurredAt,
    detail: expense.detail,
    category: expense.systemCategory
      ? { ...expense.systemCategory, source: 'SYSTEM' as const }
      : { ...expense.householdCategory!, source: 'HOUSEHOLD' as const },
  };
}

/**
 * The import's unresolved possible duplicates, each as the imported Expense
 * beside the hand-entered one (with who entered it), in the imported
 * Expenses' date order.
 */
export function reviewDuplicatesOf(duplicates: PossibleDuplicateWithSides[]) {
  return [...duplicates]
    .sort(
      (a, b) =>
        a.importedExpense.occurredAt.getTime() - b.importedExpense.occurredAt.getTime() ||
        a.manualExpense.occurredAt.getTime() - b.manualExpense.occurredAt.getTime() ||
        a.id.localeCompare(b.id),
    )
    .map(({ importedExpense, manualExpense }) => ({
      imported: toSide(importedExpense),
      manual: {
        ...toSide(manualExpense),
        recordedBy: { id: manualExpense.user.id, name: displayName(manualExpense.user) },
      },
    }));
}

/**
 * Deletes a hand-entered Expense in favour of its imported twin, keeping a
 * copy on the import so undoing it brings the Expense back. Deleting the
 * Expense deletes its pairs too (ON DELETE CASCADE).
 */
async function replaceManualExpense(
  tx: Prisma.TransactionClient,
  statementImportId: string,
  expenseId: string,
): Promise<void> {
  const expense = await tx.expense.findFirst({ where: { id: expenseId, statementImportId: null } });
  if (!expense) return;
  await tx.replacedExpense.create({
    data: {
      id: expense.id,
      statementImportId,
      amount: expense.amount,
      currency: expense.currency,
      detail: expense.detail,
      occurredAt: expense.occurredAt,
      createdAt: expense.createdAt,
      userId: expense.userId,
      householdId: expense.householdId,
      systemCategoryId: expense.systemCategoryId,
      householdCategoryId: expense.householdCategoryId,
    },
  });
  await tx.expense.delete({ where: { id: expense.id } });
}

/**
 * Undo of an import: the hand-entered Expenses its review replaced come back
 * as they were. One whose category is gone falls back to "Otros".
 */
export async function restoreReplacedExpenses(tx: Prisma.TransactionClient, statementImportId: string): Promise<void> {
  const replaced = await tx.replacedExpense.findMany({ where: { statementImportId } });
  for (const expense of replaced) {
    const uncategorised = expense.systemCategoryId === null && expense.householdCategoryId === null;
    const otros = uncategorised
      ? await tx.systemExpenseCategory.findFirstOrThrow({ where: { normalizedKey: 'otros' }, select: { id: true } })
      : null;
    await tx.expense.create({
      data: {
        id: expense.id,
        amount: expense.amount,
        currency: expense.currency,
        detail: expense.detail,
        occurredAt: expense.occurredAt,
        createdAt: expense.createdAt,
        userId: expense.userId,
        householdId: expense.householdId,
        systemCategoryId: otros?.id ?? expense.systemCategoryId,
        householdCategoryId: expense.householdCategoryId,
      },
    });
  }
  await tx.replacedExpense.deleteMany({ where: { statementImportId } });
}

/**
 * Applies the User's decisions on an import's possible duplicates: keeping
 * the imported Expense replaces the hand-entered one (and drops every pair it was
 * in, which may complete other imports); keeping both just drops the pair.
 * Every decision must name a pair of this import.
 */
export async function resolveDuplicates(
  tx: Prisma.TransactionClient,
  statementImportId: string,
  decisions: ReviewImportDto['duplicates'],
): Promise<void> {
  const pairs = await tx.possibleDuplicate.findMany({
    where: { statementImportId },
    select: { importedExpenseId: true, manualExpenseId: true },
  });
  const known = new Set(pairs.map((pair) => `${pair.importedExpenseId}:${pair.manualExpenseId}`));
  if (decisions.some((decision) => !known.has(`${decision.importedExpenseId}:${decision.manualExpenseId}`))) {
    throw new BadRequestException('Uno de los posibles duplicados no es de esta importación.');
  }

  for (const decision of decisions) {
    if (decision.keep === 'BOTH') {
      await tx.possibleDuplicate.deleteMany({
        where: { importedExpenseId: decision.importedExpenseId, manualExpenseId: decision.manualExpenseId },
      });
      continue;
    }
    const otherImports = await tx.possibleDuplicate.findMany({
      where: { manualExpenseId: decision.manualExpenseId, statementImportId: { not: statementImportId } },
      select: { statementImportId: true },
    });
    await replaceManualExpense(tx, statementImportId, decision.manualExpenseId);
    for (const other of new Set(otherImports.map((pair) => pair.statementImportId))) {
      await completeIfReviewed(tx, other);
    }
  }
}
