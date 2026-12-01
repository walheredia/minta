import { Prisma } from '../generated/prisma/client.js';
import { possibleDuplicatesInclude, reviewDuplicatesOf } from './review/review-duplicates.js';
import { reviewExpenseSelect, reviewGroupsOf } from './review/review-groups.js';
import { totalsCheckOf, type StoredTotals } from './totals-check.js';
import { toUpcomingInstallmentResponse, upcomingInstallmentOrder } from './upcoming-installment-response.js';

const orderOfCreation = [{ createdAt: 'asc' as const }, { id: 'asc' as const }];
const cardsInOrder = { orderBy: orderOfCreation } as const;

/** What a Statement Import response needs from the database. */
export const statementImportWithResult = {
  include: {
    cardAccount: { include: { cards: cardsInOrder } },
    payment: { select: { id: true } },
    createdCardAccounts: { include: { cards: cardsInOrder }, orderBy: orderOfCreation },
    createdCards: { include: { cardholder: true }, orderBy: orderOfCreation },
    createdCardholders: { orderBy: orderOfCreation },
    lines: { where: { kind: 'REFUND' as const }, orderBy: [{ date: 'asc' as const }, { id: 'asc' as const }] },
    expenses: { select: reviewExpenseSelect },
    createdUpcomingInstallments: { orderBy: upcomingInstallmentOrder },
    possibleDuplicates: possibleDuplicatesInclude,
  },
} satisfies Prisma.StatementImportDefaultArgs;

type StatementImportWithResult = Prisma.StatementImportGetPayload<typeof statementImportWithResult>;

function isoDate(date: Date | null): string | null {
  return date ? date.toISOString().slice(0, 10) : null;
}

/**
 * How a Card Account is named on screen: its alias, else "<network>
 * <issuer>" ("Visa Galicia") when all its Cards share one network, else the
 * issuer alone ("Naranja X", whose unified account mixes networks).
 */
export function cardAccountDisplayName(account: {
  alias: string | null;
  issuer: string;
  cards: { network: string | null }[];
}): string {
  if (account.alias) return account.alias;
  const networks = new Set(account.cards.map((card) => card.network));
  const [network] = networks;
  if (networks.size === 1 && network && !account.issuer.toLowerCase().includes(network.toLowerCase())) {
    return `${network} ${account.issuer}`;
  }
  return account.issuer;
}

/**
 * API shape of a Statement Import: its status for the status cards and,
 * once the Statement was read, its result. Later tickets add the totals
 * check (03), review groups (04), Upcoming Installments (05) and possible
 * duplicates (07) here.
 */
export function toStatementImportResponse(statementImport: StatementImportWithResult) {
  const { cardAccount } = statementImport;
  const extracted = cardAccount !== null;

  const totals = { ARS: new Prisma.Decimal(0), USD: new Prisma.Decimal(0) };
  for (const expense of statementImport.expenses) {
    totals[expense.currency] = totals[expense.currency].plus(expense.amount);
  }

  return {
    id: statementImport.id,
    status: statementImport.status,
    kind: statementImport.kind,
    imageCount: statementImport.imageCount,
    fileName: statementImport.fileName,
    failureReason: statementImport.failureReason,
    createdAt: statementImport.createdAt,
    finishedAt: statementImport.finishedAt,
    statement: extracted
      ? {
          cardAccount: {
            id: cardAccount.id,
            issuer: cardAccount.issuer,
            alias: cardAccount.alias,
            displayName: cardAccountDisplayName(cardAccount),
          },
          closingDate: isoDate(statementImport.closingDate),
          dueDate: isoDate(statementImport.dueDate),
          // The "cuotas a vencer" section as declared: per-month aggregates.
          upcomingInstallmentTotals: statementImport.upcomingInstallmentTotals,
          currencies: statementCurrencies(statementImport, totals),
        }
      : null,
    summary: extracted
      ? {
          expenseCount: statementImport.expenses.length,
          pendingReviewCount: statementImport.expenses.filter((expense) => expense.pendingReview).length,
          totals: { ARS: totals.ARS.toFixed(2), USD: totals.USD.toFixed(2) },
          refunds: statementImport.lines.map((line) => ({
            merchantName: line.merchantName,
            date: isoDate(line.date),
            amount: line.amount.toString(),
            currency: line.currency,
          })),
        }
      : null,
    // Pending Review Expenses grouped by Merchant, and the unresolved
    // possible duplicates of hand-entered Expenses.
    review: {
      groups: reviewGroupsOf(statementImport.expenses),
      duplicates: reviewDuplicatesOf(statementImport.possibleDuplicates),
    },
    totalsCheck: extracted ? totalsCheckOf(statementImport) : null,
    undoneAt: statementImport.undoneAt,
    /** A Statement Payment is recorded on it: undoing the import removes it too. */
    hasPayment: statementImport.payment !== null,
    created: {
      cardAccounts: statementImport.createdCardAccounts.map((account) => ({
        id: account.id,
        issuer: account.issuer,
        displayName: cardAccountDisplayName(account),
      })),
      cards: statementImport.createdCards.map((card) => ({
        id: card.id,
        label: card.label,
        lastFour: card.lastFour,
        cardholderName: card.cardholder.name,
        additional: card.additional,
      })),
      cardholders: statementImport.createdCardholders.map((cardholder) => ({
        id: cardholder.id,
        name: cardholder.name,
      })),
      upcomingInstallments: statementImport.createdUpcomingInstallments.map(toUpcomingInstallmentResponse),
    },
  };
}

/**
 * The Currencies a Statement deals in: those it declares any total for, or
 * that its lines were recorded in. A peso-only Statement has no USD figures
 * to show, so its review leaves the dollar tile out.
 */
function statementCurrencies(
  statementImport: StoredTotals,
  totals: Record<'ARS' | 'USD', Prisma.Decimal>,
): ('ARS' | 'USD')[] {
  const declares = {
    ARS: [
      statementImport.declaredBalanceDueArs,
      statementImport.declaredPreviousBalanceArs,
      statementImport.declaredPaymentsArs,
      statementImport.declaredChargesArs,
    ],
    USD: [
      statementImport.declaredBalanceDueUsd,
      statementImport.declaredPreviousBalanceUsd,
      statementImport.declaredPaymentsUsd,
      statementImport.declaredChargesUsd,
    ],
  };
  return (['ARS', 'USD'] as const).filter(
    (currency) => declares[currency].some((figure) => figure !== null) || !totals[currency].isZero(),
  );
}

export type StatementImportResponse = ReturnType<typeof toStatementImportResponse>;
