import type { Currency } from "@/lib/expenses"
import type { UpcomingInstallment } from "@/lib/statement-imports"

export const CURRENCIES: Currency[] = ["ARS", "USD"]

/** What a Card Account's next Statement already carries in one Currency. */
export interface CurrencyCommitment {
  /** The declared figure when there is one, else the sum of Cuotas pendientes. */
  amount: string
  /** The latest Statement's "cuotas a vencer" figure for that month. */
  declared: string | null
  /** The sum of the PENDING Cuotas pendientes expected that month. */
  fromInstallments: string | null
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
  recentStatements: { id: string; closingDate: string; dueDate: string }[]
  nextStatement: {
    /** "YYYY-MM" */
    month: string
    ARS: CurrencyCommitment | null
    USD: CurrencyCommitment | null
  } | null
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
  /** Each Card Account's next-Statement commitment, added up per Currency. */
  commitment: Record<Currency, string | null>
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

/** "29/10" from "2026-10-29". */
export function shortDate(isoDate: string): string {
  const [, month, day] = isoDate.split("-")
  return `${day}/${month}`
}

/** True when the declared figure and the Cuotas pendientes disagree. */
export function commitmentDiffers(commitment: CurrencyCommitment): boolean {
  return (
    commitment.declared !== null &&
    commitment.fromInstallments !== null &&
    Number(commitment.declared) !== Number(commitment.fromInstallments)
  )
}
