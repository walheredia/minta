import { formatAmount, type CategoryRef, type Currency, type ExpenseCategory } from "@/lib/expenses"

export type StatementImportStatus =
  | "PROCESSING"
  | "NEEDS_PASSWORD"
  | "READY_FOR_REVIEW"
  | "COMPLETED"
  | "FAILED"

/** A Statement Import as returned by `GET /api/statement-imports`. */
export interface StatementImport {
  id: string
  status: StatementImportStatus
  fileName: string
  failureReason: string | null
  createdAt: string
  finishedAt: string | null
  statement: {
    cardAccount: { id: string; issuer: string; alias: string | null; displayName: string }
    closingDate: string
    dueDate: string
  } | null
  summary: {
    expenseCount: number
    pendingReviewCount: number
    totals: Record<Currency, string>
    refunds: { merchantName: string; date: string | null; amount: string; currency: Currency }[]
  } | null
  created: {
    cardAccounts: { id: string; issuer: string; displayName: string }[]
    cards: { id: string; label: string; lastFour: string | null; cardholderName: string; additional: boolean }[]
    cardholders: { id: string; name: string }[]
  }
  /** What is left to review (ticket 07 adds `duplicates`). */
  review?: { groups: ReviewGroup[] }
}

/** The Pending Review Expenses of one Merchant in an import. */
export interface ReviewGroup {
  /** null groups the lines whose Merchant couldn't be identified: never remembered. */
  merchantKey: string | null
  merchantName: string
  total: Record<Currency, string>
  /** The best guess, prefilled in the picker. */
  category: ExpenseCategory
  expenses: ReviewExpense[]
}

export interface ReviewExpense {
  id: string
  amount: string
  currency: Currency
  occurredAt: string
  detail: string | null
  category: ExpenseCategory
}

/** One group's decision, as `POST /api/statement-imports/:id/review` takes it. */
export interface ReviewGroupDecision {
  merchantKey: string | null
  category: CategoryRef
  remember: boolean
  overrides: { expenseId: string; category: CategoryRef }[]
}

/** The review screen of an import. */
export function reviewPath(statementImportId: string): string {
  return `/gastos/importaciones/${statementImportId}`
}

/** Status cards poll the active imports this often while one is being read. */
export const STATUS_POLL_INTERVAL_MS = 3000

/** "28/11" from "2026-11-28". */
export function dayAndMonth(isoDate: string): string {
  const [, month, day] = isoDate.split("-")
  return `${Number(day)}/${month}`
}

function expensesLabel(count: number): string {
  return count === 1 ? "1 gasto" : `${count} gastos`
}

/** "Visa Galicia · cierre 28/11 · 23 gastos", once the Statement was read. */
export function importHeadline(statementImport: StatementImport): string | null {
  const { statement, summary } = statementImport
  if (!statement || !summary) return null
  const pending =
    summary.pendingReviewCount > 0 ? `, ${summary.pendingReviewCount} por revisar` : ""
  return `${statement.cardAccount.displayName} · cierre ${dayAndMonth(statement.closingDate)} · ${expensesLabel(summary.expenseCount)}${pending}`
}

function cardName(card: StatementImport["created"]["cards"][number]): string {
  return card.lastFour ? `${card.label} ••${card.lastFour}` : card.label
}

/**
 * What the import added besides Expenses, in one line: new Card Accounts,
 * Cards and Cardholders, and refunds that were listed but not recorded.
 */
export function importNews(statementImport: StatementImport): string[] {
  const { created, summary } = statementImport
  const news: string[] = []

  // A new Card Account brings its Cards along: say how many instead of
  // listing labels that often repeat ("Visa Gold, Visa Gold"). Cards are
  // named only when they join a Card Account Minta already knew.
  const newAccounts = created.cardAccounts.map((account) =>
    created.cards.length > 1 ? `${account.displayName} (${created.cards.length} tarjetas)` : account.displayName
  )
  const newThings = [
    ...newAccounts,
    ...(created.cardAccounts.length > 0 ? [] : created.cards.map(cardName)),
    ...created.cardholders.map((cardholder) => cardholder.name),
  ]
  if (newThings.length > 0) news.push(`Nuevo: ${newThings.join(", ")}`)

  const refunds = summary?.refunds ?? []
  if (refunds.length === 1) {
    news.push(`Una devolución de ${formatAmount(refunds[0].amount, refunds[0].currency)} no se cargó como gasto`)
  } else if (refunds.length > 1) {
    news.push(`${refunds.length} devoluciones no se cargaron como gastos`)
  }

  return news
}

export function isFinished(statementImport: StatementImport): boolean {
  return statementImport.status === "COMPLETED" || statementImport.status === "FAILED"
}
