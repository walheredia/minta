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
    /** The installments still to come of the plans this Statement billed. */
    upcomingInstallments: UpcomingInstallment[]
  }
  /** What is left to review. */
  review?: { groups: ReviewGroup[]; duplicates: PossibleDuplicate[] }
}

/**
 * An imported Expense with the same amount and Currency as a hand-entered
 * one of the Household, dated within 3 days.
 */
export interface PossibleDuplicate {
  imported: ReviewExpense
  manual: ReviewExpense & { recordedBy: { id: string; name: string } }
}

/** One possible duplicate's decision, as the review batch takes it. */
export interface DuplicateDecision {
  importedExpenseId: string
  manualExpenseId: string
  /** IMPORTED deletes the hand-entered Expense; BOTH keeps the two. */
  keep: "IMPORTED" | "BOTH"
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

// The API also sends `statement.upcomingInstallmentTotals`
// (UpcomingInstallmentMonthTotal[] | null); add it to StatementImport when a
// screen shows it.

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
export function dayAndMonth(isoDate: string): string {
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

/** "Visa Gold ••1234", or just the label when no last four is known. */
export function cardName(card: StatementImport["created"]["cards"][number]): string {
  return card.lastFour ? `${card.label} ••${card.lastFour}` : card.label
}

/**
 * What the import added besides Expenses, in one line: new Card Accounts,
 * Cards and Cardholders, refunds that were listed but not recorded, and
 * possible duplicates of hand-entered Expenses.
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

  const duplicates = statementImport.review?.duplicates.length ?? 0
  if (duplicates === 1) {
    news.push("1 gasto puede estar repetido con uno cargado a mano")
  } else if (duplicates > 1) {
    news.push(`${duplicates} gastos pueden estar repetidos con otros cargados a mano`)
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

/** The Household's monthly import quota, from `GET /api/statement-imports/quota`. */
export interface ImportQuota {
  pdf: { used: number; limit: number }
  images: { used: number; limit: number }
  /** "YYYY-MM-DD", the 1st of next month. */
  resetsOn: string
}

/** The quota line warns once this few PDF imports remain. */
const PDF_WARNING_AT = 2
/** ...or once fewer screenshots remain than one upload can carry (5 files). */
const IMAGES_WARNING_AT = 5

function pdfLeftPhrase(remaining: number): string {
  if (remaining === 0) return "no te quedan importaciones de PDF"
  return remaining === 1 ? "te queda 1 importación de PDF" : `te quedan ${remaining} importaciones de PDF`
}

function imagesLeftPhrase(remaining: number): string {
  if (remaining === 0) return "no te quedan capturas"
  return remaining === 1 ? "te queda 1 captura" : `te quedan ${remaining} capturas`
}

/**
 * The muted line under "Importar resumen": nothing while plenty remain, what
 * is left of the PDF and screenshot quotas near either limit, and when it
 * renews once both are spent. `exhausted` (both spent) disables the picker,
 * which takes PDFs and screenshots.
 */
export function quotaNotice(quota: ImportQuota): { message: string; exhausted: boolean } | null {
  const pdfLeft = Math.max(0, quota.pdf.limit - quota.pdf.used)
  const imagesLeft = Math.max(0, quota.images.limit - quota.images.used)
  if (pdfLeft === 0 && imagesLeft === 0) {
    return { message: `Llegaste al límite de este mes. Se renueva el ${dayAndMonth(quota.resetsOn)}.`, exhausted: true }
  }
  const phrases = [
    ...(pdfLeft <= PDF_WARNING_AT ? [pdfLeftPhrase(pdfLeft)] : []),
    ...(imagesLeft <= IMAGES_WARNING_AT ? [imagesLeftPhrase(imagesLeft)] : []),
  ]
  if (phrases.length === 0) return null
  const sentence = `${phrases.join(" y ")} este mes`
  return { message: sentence.charAt(0).toUpperCase() + sentence.slice(1), exhausted: false }
}

/**
 * The Upcoming Installments an import created, one entry per purchase:
 * "Sport 78 · 5 cuotas de $ 10.000,00".
 */
export function upcomingPlans(upcoming: UpcomingInstallment[]): { key: string; label: string }[] {
  const plans = new Map<string, { installment: UpcomingInstallment; count: number }>()
  for (const installment of upcoming) {
    const key = [installment.merchantName, installment.purchaseDate, installment.count, installment.amount, installment.currency].join("|")
    const plan = plans.get(key)
    if (plan) plan.count += 1
    else plans.set(key, { installment, count: 1 })
  }
  return [...plans].map(([key, { installment, count }]) => ({
    key,
    label: `${installment.merchantName} · ${count === 1 ? "1 cuota" : `${count} cuotas`} de ${formatAmount(installment.amount, installment.currency)}`,
  }))
}

export function isFinished(statementImport: StatementImport): boolean {
  return statementImport.status === "COMPLETED" || statementImport.status === "FAILED"
}
