import { Prisma } from '../../generated/prisma/client.js';

const categorySelect = { select: { id: true, name: true } } as const;

/** What review groups need of an import's Expenses. */
export const reviewExpenseSelect = {
  id: true,
  amount: true,
  currency: true,
  occurredAt: true,
  detail: true,
  pendingReview: true,
  merchantKey: true,
  merchantName: true,
  systemCategory: categorySelect,
  householdCategory: categorySelect,
} satisfies Prisma.ExpenseSelect;

type ReviewExpense = Prisma.ExpenseGetPayload<{ select: typeof reviewExpenseSelect }>;

/** Name of the group of lines whose Merchant could not be identified. */
const UNKNOWN_MERCHANT_NAME = 'Otros movimientos';

function categoryOf(expense: ReviewExpense) {
  return expense.systemCategory
    ? { ...expense.systemCategory, source: 'SYSTEM' as const }
    : { ...expense.householdCategory!, source: 'HOUSEHOLD' as const };
}

/**
 * The import's Pending Review Expenses grouped by Merchant, so the User
 * classifies "MercadoLibre · 3 movimientos" once. Each group carries its
 * best guess (the category of its first Expense), its total per Currency and
 * its Expenses in date order. Lines with no Merchant key share one group,
 * which can be classified but never becomes a Merchant Rule. Biggest groups
 * first.
 */
export function reviewGroupsOf(expenses: ReviewExpense[]) {
  const byKey = new Map<string | null, ReviewExpense[]>();
  for (const expense of expenses) {
    if (!expense.pendingReview) continue;
    const group = byKey.get(expense.merchantKey) ?? [];
    group.push(expense);
    byKey.set(expense.merchantKey, group);
  }

  const groups = [...byKey.entries()].map(([merchantKey, members]) => {
    members.sort((a, b) => a.occurredAt.getTime() - b.occurredAt.getTime() || a.id.localeCompare(b.id));
    const totals = { ARS: new Prisma.Decimal(0), USD: new Prisma.Decimal(0) };
    for (const expense of members) totals[expense.currency] = totals[expense.currency].plus(expense.amount);
    const names = new Set(members.map((expense) => expense.merchantName ?? expense.detail ?? ''));
    const [firstName] = names;
    return {
      merchantKey,
      merchantName: firstName && (merchantKey !== null || names.size === 1) ? firstName : UNKNOWN_MERCHANT_NAME,
      total: { ARS: totals.ARS.toFixed(2), USD: totals.USD.toFixed(2) },
      category: categoryOf(members[0]),
      expenses: members.map((expense) => ({
        id: expense.id,
        amount: expense.amount.toString(),
        currency: expense.currency,
        occurredAt: expense.occurredAt,
        detail: expense.detail,
        category: categoryOf(expense),
      })),
      sortTotal: totals.ARS.plus(totals.USD),
    };
  });

  return groups
    .sort(
      (a, b) =>
        b.expenses.length - a.expenses.length ||
        b.sortTotal.comparedTo(a.sortTotal) ||
        a.merchantName.localeCompare(b.merchantName, 'es-AR'),
    )
    .map(({ sortTotal: _sortTotal, ...group }) => group);
}
