import { formatAmount, type Currency } from "@/lib/expenses"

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
  /** A PDF, or the screenshots uploaded together. */
  kind: "PDF" | "IMAGES"
  imageCount: number
  /** The PDF's name, or the first screenshot's. */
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
  /** Extracted lines vs. the Statement's declared period charges; null until read. */
  totalsCheck: {
    status: "MATCHES" | "MISMATCH" | "UNCHECKED"
    /** `difference` is declared - extracted: positive when lines are missing. */
    currencies: { currency: Currency; declared: string; extracted: string; difference: string }[]
  } | null
  undoneAt: string | null
  created: {
    cardAccounts: { id: string; issuer: string; displayName: string }[]
    cards: { id: string; label: string; lastFour: string | null; cardholderName: string; additional: boolean }[]
    cardholders: { id: string; name: string }[]
  }
}

// The API also sends `statement.upcomingInstallmentTotals`
// (UpcomingInstallmentMonthTotal[] | null) and `created.upcomingInstallments`
// (UpcomingInstallment[]); add them to StatementImport when a screen shows them.

/** One month of a Statement's "cuotas a vencer" section, as declared. */
export interface UpcomingInstallmentMonthTotal {
  /** "YYYY-MM" */
  month: string
  ARS: string | null
  USD: string | null
  /** True when the figure groups this month and every later one. */
  includesLaterMonths: boolean
}

/** A future installment not billed yet ("Cuota pendiente"), from `GET /api/upcoming-installments`. */
export interface UpcomingInstallment {
  id: string
  cardAccountId: string
  merchantName: string
  purchaseDate: string
  number: number
  count: number
  amount: string
  currency: Currency
  /** "YYYY-MM" */
  expectedBillingMonth: string
  status: "PENDING" | "MISSING" | "DISMISSED" | "BILLED"
}

/** Status cards poll the active imports this often while one is being read. */
export const STATUS_POLL_INTERVAL_MS = 3000

/** "28/11" from "2026-11-28". */
function dayAndMonth(isoDate: string): string {
  const [, month, day] = isoDate.split("-")
  return `${Number(day)}/${month}`
}

/** What the import reads: the PDF's name, or "3 capturas" for screenshots. */
export function importSourceLabel(statementImport: Pick<StatementImport, "kind" | "imageCount" | "fileName">): string {
  if (statementImport.kind === "IMAGES" && statementImport.imageCount > 1) {
    return `${statementImport.imageCount} capturas`
  }
  return statementImport.fileName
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

/**
 * How far the extracted lines are from the Statement's total, one sentence
 * per direction: "Faltan $ 1.000,00 y US$ 0,01." Null when they match or
 * couldn't be checked.
 */
export function totalsDifference(statementImport: StatementImport): string | null {
  const check = statementImport.totalsCheck
  if (check?.status !== "MISMATCH") return null

  const missing: string[] = []
  const extra: string[] = []
  for (const { currency, difference } of check.currencies) {
    const amount = Number(difference)
    if (amount > 0) missing.push(formatAmount(amount, currency))
    if (amount < 0) extra.push(formatAmount(-amount, currency))
  }
  const sentences = [
    extra.length > 0 ? `Sobran ${extra.join(" y ")}.` : null,
    missing.length > 0 ? `Faltan ${missing.join(" y ")}.` : null,
  ]
  return sentences.filter((sentence) => sentence !== null).join(" ")
}

/** Imports that recorded Expenses, so they can be undone. */
export function canBeUndone(statementImport: StatementImport): boolean {
  return (
    statementImport.undoneAt === null &&
    (statementImport.status === "COMPLETED" || statementImport.status === "READY_FOR_REVIEW")
  )
}

export function isFinished(statementImport: StatementImport): boolean {
  return statementImport.status === "COMPLETED" || statementImport.status === "FAILED"
}
