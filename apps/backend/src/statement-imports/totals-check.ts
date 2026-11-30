import { Prisma } from '../generated/prisma/client.js';

type Decimal = Prisma.Decimal;
type Currency = 'ARS' | 'USD';

/** What an import stored about one Currency's totals. */
interface StoredCurrencyTotals {
  balanceDue: Decimal | null;
  previousBalance: Decimal | null;
  payments: Decimal | null;
  charges: Decimal | null;
  extracted: Decimal | null;
  adjustments: Decimal | null;
}

/** The Statement's figures the totals check reads, as stored on the import. */
export interface StoredTotals {
  declaredBalanceDueArs: Decimal | null;
  declaredBalanceDueUsd: Decimal | null;
  declaredPreviousBalanceArs: Decimal | null;
  declaredPreviousBalanceUsd: Decimal | null;
  declaredPaymentsArs: Decimal | null;
  declaredPaymentsUsd: Decimal | null;
  declaredChargesArs: Decimal | null;
  declaredChargesUsd: Decimal | null;
  extractedChargesArs: Decimal | null;
  extractedChargesUsd: Decimal | null;
  extractedAdjustmentsArs: Decimal | null;
  extractedAdjustmentsUsd: Decimal | null;
}

export interface CurrencyTotalsCheck {
  currency: Currency;
  declared: string;
  extracted: string;
  /** declared - extracted: positive when lines are missing. */
  difference: string;
}

export interface TotalsCheck {
  /** UNCHECKED when the Statement lets no Currency be compared. */
  status: 'MATCHES' | 'MISMATCH' | 'UNCHECKED';
  currencies: CurrencyTotalsCheck[];
}

/**
 * The period's charges the Statement declares: the subtotal it prints, else
 * balance due - previous balance + payments - adjustments ("saldo actual"
 * alone carries the previous balance and payments, so it isn't comparable;
 * adjustments such as a debt transfer move the balance without being
 * charges). Null when the Statement doesn't give enough to know.
 */
function declaredCharges(totals: StoredCurrencyTotals): Decimal | null {
  if (totals.charges) return totals.charges;
  const { balanceDue, previousBalance, payments, adjustments } = totals;
  if (!balanceDue || !previousBalance || !payments) return null;
  return balanceDue
    .minus(previousBalance)
    .plus(payments)
    .minus(adjustments ?? 0);
}

function checkCurrency(currency: Currency, totals: StoredCurrencyTotals): CurrencyTotalsCheck | null {
  const declared = declaredCharges(totals);
  if (!declared) return null;
  const extracted = totals.extracted ?? new Prisma.Decimal(0);
  return {
    currency,
    declared: declared.toFixed(2),
    extracted: extracted.toFixed(2),
    difference: declared.minus(extracted).toFixed(2),
  };
}

/**
 * Pipeline step 11's totals check (spec, "Duplicates and totals"): per
 * Currency, this period's extracted charges (purchases, installments, taxes,
 * interest and fees, minus refunds) against what the Statement declares.
 * A difference tells the User a line was likely missed.
 */
export function totalsCheckOf(stored: StoredTotals): TotalsCheck {
  const currencies = [
    checkCurrency('ARS', {
      balanceDue: stored.declaredBalanceDueArs,
      previousBalance: stored.declaredPreviousBalanceArs,
      payments: stored.declaredPaymentsArs,
      charges: stored.declaredChargesArs,
      extracted: stored.extractedChargesArs,
      adjustments: stored.extractedAdjustmentsArs,
    }),
    checkCurrency('USD', {
      balanceDue: stored.declaredBalanceDueUsd,
      previousBalance: stored.declaredPreviousBalanceUsd,
      payments: stored.declaredPaymentsUsd,
      charges: stored.declaredChargesUsd,
      extracted: stored.extractedChargesUsd,
      adjustments: stored.extractedAdjustmentsUsd,
    }),
  ].filter((check) => check !== null);

  if (currencies.length === 0) return { status: 'UNCHECKED', currencies };
  const matches = currencies.every((check) => new Prisma.Decimal(check.difference).isZero());
  return { status: matches ? 'MATCHES' : 'MISMATCH', currencies };
}
