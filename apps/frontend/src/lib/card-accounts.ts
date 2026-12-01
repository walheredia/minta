import type { Currency } from "@/lib/expenses"
import type { UpcomingInstallment } from "@/lib/statement-imports"

export const CURRENCIES: Currency[] = ["ARS", "USD"]

/**
 * What a Commitment figure is: paid on a Statement ("pagado"), the balance
 * an imported Statement asks for ("a pagar"), or the installments already
 * known for a Statement not imported yet ("mínimo"; new purchases add to it).
 */
export type CommitmentKind = "paid" | "due" | "floor"

export const COMMITMENT_KINDS: CommitmentKind[] = ["paid", "due", "floor"]

export const KIND_LABELS: Record<CommitmentKind, string> = { paid: "Pagado", due: "A pagar", floor: "Mínimo" }

/** One Currency of a Card Account's Commitment in one month. */
export interface CurrencyCommitment {
  amount: string
  /** Floor only: the latest Statement's "cuotas a vencer" figure for that month. */
  declared: string | null
  /** Floor only: the sum of the PENDING Cuotas pendientes expected that month. */
  fromInstallments: string | null
}

/** A Card Account's Commitment in one month ("YYYY-MM", the month it is due). */
export interface AccountMonthCommitment {
  month: string
  kind: CommitmentKind
  /** The imported Statement it refers to; null for a floor. */
  statementId: string | null
  ARS: CurrencyCommitment | null
  USD: CurrencyCommitment | null
}

/** One Currency of the Household's Commitment in one month, per kind. */
export type CurrencySubtotals = Record<CommitmentKind, string | null>

export interface HouseholdCommitment {
  /** "YYYY-MM" */
  currentMonth: string
  /** From the current month through the last one with a figure (at least three). */
  months: { month: string; ARS: CurrencySubtotals | null; USD: CurrencySubtotals | null }[]
}

export type PaymentKind = "FULL" | "PARTIAL"

/** What the Household paid on one Statement (ADR 0009); never an Expense. */
export interface StatementPayment {
  amountArs: string | null
  amountUsd: string | null
  kind: PaymentKind
  /** "YYYY-MM-DD" */
  paidOn: string
}

/** "Pagado", "Pago parcial" or "Sin pagar". */
export function paymentStatus(payment: StatementPayment | null): string {
  if (!payment) return "Sin pagar"
  return payment.kind === "FULL" ? "Pagado" : "Pago parcial"
}

export interface CardAccount {
  id: string
  alias: string | null
  /** The alias, else issuer and network ("Visa BBVA"). */
  displayName: string
  issuer: string
  accountSuffix: string | null
  cards: {
    id: string
    label: string
    network: string | null
    lastFour: string | null
    additional: boolean
    cardholder: { id: string; name: string }
  }[]
  /** Newest first. */
  recentStatements: {
    id: string
    closingDate: string
    dueDate: string
    /** What the Statement asks for per Currency (printed, else derived); a full payment starts from it. */
    balanceDue: Record<Currency, string | null>
    payment: StatementPayment | null
  }[]
  /** Month by month from the current one, only months with a figure. */
  commitments: AccountMonthCommitment[]
  /** Closing month ("YYYY-MM") of a Statement that should have closed and wasn't imported. */
  missingStatementMonth: string | null
  /** PENDING ones and the MISSING ones ("No apareció") waiting to be dismissed. */
  upcomingInstallments: UpcomingInstallment[]
}

export interface Cardholder {
  id: string
  name: string
  /** The User of the Household it is linked to. */
  user: { id: string; name: string } | null
}

/** `GET /api/card-accounts`: everything the Tarjetas screen shows. */
export interface CardAccountsOverview {
  /** Every Card Account's Commitment, added up per month, Currency and kind. */
  commitment: HouseholdCommitment
  cardAccounts: CardAccount[]
  cardholders: Cardholder[]
  /** The Household's Users, to link Cardholders to. */
  members: { id: string; name: string }[]
}

/** "noviembre" from "2026-11". */
export function monthName(month: string): string {
  const [year, monthNumber] = month.split("-").map(Number)
  return new Date(Date.UTC(year, monthNumber - 1, 1)).toLocaleDateString("es-AR", {
    month: "long",
    timeZone: "UTC",
  })
}

/** "diciembre", or "enero 2027" when the year differs from `currentMonth`'s. */
export function monthLabel(month: string, currentMonth: string): string {
  const name = monthName(month)
  return month.slice(0, 4) === currentMonth.slice(0, 4) ? name : `${name} ${month.slice(0, 4)}`
}

/** The sum of a month's subtotals in one Currency, as a number (0 when none). */
export function subtotalSum(subtotals: CurrencySubtotals | null): number {
  if (!subtotals) return 0
  // Added up in cents, so two-decimal figures don't pick up floating-point noise.
  const cents = COMMITMENT_KINDS.reduce((sum, kind) => sum + Math.round(Number(subtotals[kind] ?? 0) * 100), 0)
  return cents / 100
}

/** "29/10" from "2026-10-29". */
export function shortDate(isoDate: string): string {
  const [, month, day] = isoDate.split("-")
  return `${day}/${month}`
}

/** True when a floor's declared figure and the Cuotas pendientes disagree. */
export function commitmentDiffers(commitment: CurrencyCommitment): boolean {
  return (
    commitment.declared !== null &&
    commitment.fromInstallments !== null &&
    Number(commitment.declared) !== Number(commitment.fromInstallments)
  )
}
