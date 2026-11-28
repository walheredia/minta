import { Prisma } from '../generated/prisma/client.js';
import type { Currency } from '../generated/prisma/client.js';

const CURRENCIES: Currency[] = ['ARS', 'USD'];

/** What a Card Account's next Statement already carries in one Currency. */
export interface CurrencyCommitment {
  /** The commitment: the declared figure when there is one, else the computed one. */
  amount: string;
  /** The latest Statement's "cuotas a vencer" figure for that month, if printed. */
  declared: string | null;
  /** The sum of the PENDING Upcoming Installments expected that month, if any. */
  fromInstallments: string | null;
}

export interface NextStatementCommitment {
  /** "YYYY-MM": the month after the latest Statement's closing month. */
  month: string;
  ARS: CurrencyCommitment | null;
  USD: CurrencyCommitment | null;
}

export interface LatestStatement {
  closingDate: Date;
  /** The stored "cuotas a vencer" section: [{ month, ARS, USD, includesLaterMonths }] or null. */
  upcomingInstallmentTotals: Prisma.JsonValue;
}

export interface PendingInstallment {
  amount: Prisma.Decimal;
  currency: Currency;
  expectedBillingMonth: Date;
}

function monthAfter(date: Date): string {
  const next = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1));
  return next.toISOString().slice(0, 7);
}

/** The declared figure for `month` in `currency`, read defensively from stored JSON. */
function declaredFigure(totals: Prisma.JsonValue, month: string, currency: Currency): Prisma.Decimal | null {
  if (!Array.isArray(totals)) return null;
  for (const entry of totals) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry) || entry.month !== month) continue;
    const figure = entry[currency];
    return typeof figure === 'string' || typeof figure === 'number' ? new Prisma.Decimal(figure) : null;
  }
  return null;
}

/**
 * What a Card Account's next Statement already carries, per Currency (spec,
 * Further Notes). The declared "cuotas a vencer" figure wins, since it also
 * counts installments of purchases made before the first import; without
 * one, the PENDING Upcoming Installments expected that month add up to it.
 * Both are returned so the screen can note when they differ. It is a floor:
 * new purchases add to it. Currencies are never mixed (ADR 0002).
 */
export function nextStatementCommitment(
  latest: LatestStatement | null,
  pending: PendingInstallment[],
): NextStatementCommitment | null {
  if (!latest) return null;
  const month = monthAfter(latest.closingDate);

  const commitment: NextStatementCommitment = { month, ARS: null, USD: null };
  for (const currency of CURRENCIES) {
    const due = pending.filter(
      (upcoming) => upcoming.currency === currency && upcoming.expectedBillingMonth.toISOString().slice(0, 7) === month,
    );
    const fromInstallments = due.length
      ? due.reduce((sum, upcoming) => sum.plus(upcoming.amount), new Prisma.Decimal(0))
      : null;
    const declared = declaredFigure(latest.upcomingInstallmentTotals, month, currency);
    const amount = declared ?? fromInstallments;
    if (!amount) continue;
    commitment[currency] = {
      amount: amount.toString(),
      declared: declared?.toString() ?? null,
      fromInstallments: fromInstallments?.toString() ?? null,
    };
  }
  return commitment;
}

/** The Household's overall commitment: each Card Account's, added up per Currency. */
export function overallCommitment(commitments: (NextStatementCommitment | null)[]): Record<Currency, string | null> {
  const overall: Record<Currency, string | null> = { ARS: null, USD: null };
  for (const currency of CURRENCIES) {
    const amounts = commitments.flatMap((commitment) => (commitment?.[currency] ? [commitment[currency].amount] : []));
    if (amounts.length) {
      overall[currency] = amounts.reduce((sum, amount) => sum.plus(amount), new Prisma.Decimal(0)).toString();
    }
  }
  return overall;
}
