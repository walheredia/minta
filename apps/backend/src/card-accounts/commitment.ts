import { Prisma } from '../generated/prisma/client.js';
import type { Currency } from '../generated/prisma/client.js';

type Decimal = Prisma.Decimal;

const CURRENCIES: Currency[] = ['ARS', 'USD'];

/** How many months the window spans from the current one, at least. */
const WINDOW_MONTHS = 3;

/**
 * What a Commitment figure is (GLOSSARY, "Commitment"): what was paid on a
 * Statement, the balance an imported Statement says is due, or the floor of
 * one not imported yet (installments already known; new purchases add to it).
 */
export type CommitmentKind = 'paid' | 'due' | 'floor';

/** One Currency of one Card Account's Commitment in one month. */
export interface CurrencyCommitment {
  amount: string;
  /** Floor only: the latest Statement's "cuotas a vencer" figure for that month, if printed. */
  declared: string | null;
  /** Floor only: the sum of the PENDING Upcoming Installments expected that month, if any. */
  fromInstallments: string | null;
}

/** One Card Account's Commitment in one month ("YYYY-MM", the month it is due). */
export interface AccountMonthCommitment {
  month: string;
  kind: CommitmentKind;
  /** The imported Statement it refers to; null for a floor. */
  statementId: string | null;
  ARS: CurrencyCommitment | null;
  USD: CurrencyCommitment | null;
}

/** One Currency of the Household's Commitment in one month, per kind. */
export type CurrencySubtotals = Record<CommitmentKind, string | null>;

export interface HouseholdMonthCommitment {
  month: string;
  ARS: CurrencySubtotals | null;
  USD: CurrencySubtotals | null;
}

export interface HouseholdCommitment {
  /** "YYYY-MM": today's month. */
  currentMonth: string;
  /** From the current month through the last month with a figure (at least three). */
  months: HouseholdMonthCommitment[];
}

/** An imported Statement as the Commitment reads it. */
export interface CommitmentStatement {
  id: string;
  closingDate: Date;
  dueDate: Date | null;
  /** The stored "cuotas a vencer" section: [{ month, ARS, USD, includesLaterMonths }] or null. */
  upcomingInstallmentTotals: Prisma.JsonValue;
  balanceDue: Record<Currency, Decimal | null>;
  previousBalance: Record<Currency, Decimal | null>;
  payments: Record<Currency, Decimal | null>;
  extractedCharges: Record<Currency, Decimal | null>;
  /** The Statement Payment recorded on it, if any. */
  payment: { amounts: Record<Currency, Decimal | null> } | null;
}

export interface PendingInstallment {
  amount: Decimal;
  currency: Currency;
  expectedBillingMonth: Date;
}

/** Months as a number (year * 12 + month index), to add and compare. */
function monthIndex(date: Date): number {
  return date.getUTCFullYear() * 12 + date.getUTCMonth();
}

function monthIndexOf(month: string): number {
  const [year, monthNumber] = month.split('-').map(Number);
  return year * 12 + monthNumber - 1;
}

function monthOf(index: number): string {
  const year = Math.floor(index / 12);
  const month = (index % 12) + 1;
  return `${year}-${String(month).padStart(2, '0')}`;
}

/** Today's date ("YYYY-MM-DD") in Buenos Aires, where every Household lives. */
export function todayInArgentina(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }).format(now);
}

/** The first day of `today`'s month: the earliest due date the Commitment looks at. */
export function startOfMonth(today: string): Date {
  return new Date(`${today.slice(0, 7)}-01T00:00:00Z`);
}

/** The declared figure for `month` in `currency`, read defensively; grouped entries never count. */
function declaredFigure(totals: Prisma.JsonValue, month: string, currency: Currency): Decimal | null {
  if (!Array.isArray(totals)) return null;
  for (const entry of totals) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry) || entry.month !== month) continue;
    if (entry.includesLaterMonths === true) return null;
    const figure = entry[currency];
    return typeof figure === 'string' || typeof figure === 'number' ? new Prisma.Decimal(figure) : null;
  }
  return null;
}

/** Closing months ("YYYY-MM") the declared section gives a single-month figure for. */
function declaredMonths(totals: Prisma.JsonValue): string[] {
  if (!Array.isArray(totals)) return [];
  return totals.flatMap((entry) =>
    entry && typeof entry === 'object' && !Array.isArray(entry) && typeof entry.month === 'string' && entry.includesLaterMonths !== true
      ? [entry.month]
      : [],
  );
}

function figure(amount: Decimal): CurrencyCommitment {
  return { amount: amount.toFixed(2), declared: null, fromInstallments: null };
}

/**
 * What an imported Statement asks for in `currency`: the balance it prints,
 * else this period's extracted charges plus the previous balance minus
 * payments (unknown parts count as zero). Null when nothing is known.
 */
export function balanceDue(statement: CommitmentStatement, currency: Currency): Decimal | null {
  const printed = statement.balanceDue[currency];
  if (printed) return printed;
  const charges = statement.extractedCharges[currency];
  if (!charges) return null;
  return charges.plus(statement.previousBalance[currency] ?? 0).minus(statement.payments[currency] ?? 0);
}

function importedCommitment(statement: CommitmentStatement, month: string): AccountMonthCommitment | null {
  const kind: CommitmentKind = statement.payment ? 'paid' : 'due';
  const commitment: AccountMonthCommitment = { month, kind, statementId: statement.id, ARS: null, USD: null };
  for (const currency of CURRENCIES) {
    const amount = statement.payment ? statement.payment.amounts[currency] : balanceDue(statement, currency);
    // A negative balance is money in favour: nothing to pay.
    if (amount && amount.greaterThan(0)) commitment[currency] = figure(amount);
  }
  return commitment.ARS || commitment.USD || statement.payment ? commitment : null;
}

function floorCommitment(
  latest: CommitmentStatement,
  pending: PendingInstallment[],
  closingMonth: string,
  month: string,
): AccountMonthCommitment | null {
  const commitment: AccountMonthCommitment = { month, kind: 'floor', statementId: null, ARS: null, USD: null };
  for (const currency of CURRENCIES) {
    const due = pending.filter(
      (upcoming) => upcoming.currency === currency && upcoming.expectedBillingMonth.toISOString().slice(0, 7) === closingMonth,
    );
    const fromInstallments = due.length
      ? due.reduce((sum, upcoming) => sum.plus(upcoming.amount), new Prisma.Decimal(0))
      : null;
    const declared = declaredFigure(latest.upcomingInstallmentTotals, closingMonth, currency);
    const amount = declared ?? fromInstallments;
    if (!amount || amount.isZero()) continue;
    commitment[currency] = {
      amount: amount.toFixed(2),
      declared: declared?.toFixed(2) ?? null,
      fromInstallments: fromInstallments?.toFixed(2) ?? null,
    };
  }
  return commitment.ARS || commitment.USD ? commitment : null;
}

/** Months between a Statement's closing and its due date (0 or 1 in practice); 1 when unknown. */
function closingToDueGap(statement: CommitmentStatement): number {
  return statement.dueDate ? monthIndex(statement.dueDate) - monthIndex(statement.closingDate) : 1;
}

/**
 * One Card Account's Commitment from `today`'s month on (GLOSSARY,
 * "Commitment"), month by month. Each Statement counts in the month it is
 * due. An imported one counts what was paid on it, else its balance due; a
 * Statement not imported yet counts its floor: the latest Statement's
 * declared "cuotas a vencer" for its closing month, else the PENDING
 * Upcoming Installments expected then. Its due month is estimated with the
 * latest Statement's closing-to-due gap. Currencies are never mixed (ADR 0002).
 *
 * `statements` are the account's standing Statements, newest closing first;
 * those due before `today`'s month are ignored.
 */
export function accountCommitments(
  today: string,
  statements: CommitmentStatement[],
  pending: PendingInstallment[],
): AccountMonthCommitment[] {
  const [latest] = statements;
  if (!latest) return [];
  const current = monthIndexOf(today.slice(0, 7));
  const gap = closingToDueGap(latest);
  const byMonth = new Map<number, AccountMonthCommitment>();

  for (const statement of statements) {
    const due = statement.dueDate ? monthIndex(statement.dueDate) : monthIndex(statement.closingDate) + closingToDueGap(statement);
    if (due < current || byMonth.has(due)) continue;
    const commitment = importedCommitment(statement, monthOf(due));
    if (commitment) byMonth.set(due, commitment);
  }

  const latestClosing = monthIndex(latest.closingDate);
  const knownClosings = [
    ...declaredMonths(latest.upcomingInstallmentTotals).map(monthIndexOf),
    ...pending.map((upcoming) => monthIndex(upcoming.expectedBillingMonth)),
  ];
  const lastClosing = Math.max(latestClosing, ...knownClosings);
  for (let closing = latestClosing + 1; closing <= lastClosing; closing++) {
    const due = closing + gap;
    if (due < current || byMonth.has(due)) continue;
    const commitment = floorCommitment(latest, pending, monthOf(closing), monthOf(due));
    if (commitment) byMonth.set(due, commitment);
  }

  return [...byMonth.entries()].sort(([a], [b]) => a - b).map(([, commitment]) => commitment);
}

/**
 * The Household's Commitment: every Card Account's, added up per month,
 * Currency and kind, from today's month through the last month with a
 * figure (at least three months). Never summed across Currencies (ADR 0002).
 */
export function householdCommitment(today: string, perAccount: AccountMonthCommitment[][]): HouseholdCommitment {
  const current = monthIndexOf(today.slice(0, 7));
  const all = perAccount.flat();
  const last = Math.max(current + WINDOW_MONTHS - 1, ...all.map((commitment) => monthIndexOf(commitment.month)));

  const months: HouseholdMonthCommitment[] = [];
  for (let index = current; index <= last; index++) {
    const month = monthOf(index);
    const inMonth = all.filter((commitment) => commitment.month === month);
    const entry: HouseholdMonthCommitment = { month, ARS: null, USD: null };
    for (const currency of CURRENCIES) {
      const subtotals: Record<CommitmentKind, Decimal | null> = { paid: null, due: null, floor: null };
      for (const commitment of inMonth) {
        const amount = commitment[currency]?.amount;
        if (!amount) continue;
        subtotals[commitment.kind] = (subtotals[commitment.kind] ?? new Prisma.Decimal(0)).plus(amount);
      }
      if (subtotals.paid || subtotals.due || subtotals.floor) {
        entry[currency] = {
          paid: subtotals.paid?.toFixed(2) ?? null,
          due: subtotals.due?.toFixed(2) ?? null,
          floor: subtotals.floor?.toFixed(2) ?? null,
        };
      }
    }
    months.push(entry);
  }
  return { currentMonth: monthOf(current), months };
}

/**
 * When a Card Account's next Statement should already have closed (today is
 * past its latest imported closing date plus one month) and wasn't imported:
 * that Statement's closing month. Null otherwise.
 */
export function missingStatementMonth(today: string, latestClosingDate: Date | null): string | null {
  if (!latestClosingDate) return null;
  const nextIndex = monthIndex(latestClosingDate) + 1;
  const lastDay = new Date(Date.UTC(Math.floor(nextIndex / 12), (nextIndex % 12) + 1, 0)).getUTCDate();
  const day = Math.min(latestClosingDate.getUTCDate(), lastDay);
  const estimated = `${monthOf(nextIndex)}-${String(day).padStart(2, '0')}`;
  return today > estimated ? monthOf(nextIndex) : null;
}
