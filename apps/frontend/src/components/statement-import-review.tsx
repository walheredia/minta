"use client"

import { useEffect, useRef, useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { ArrowLeft, ChevronDown, CircleAlert, CircleCheck, Info, TriangleAlert, Undo2 } from "lucide-react"
import { cn } from "cn"
import { CategoryCombobox } from "@/components/category-combobox"
import { LoadError, loadJson, type LoadFailure } from "@/components/load-error"
import { StatTile } from "@/components/stat-tile"
import { Button, buttonVariants } from "@/components/ui/button"
import { Card, cardSurface } from "@/components/ui/card"
import { Checkbox } from "@/components/ui/checkbox"
import { Label } from "@/components/ui/label"
import { Skeleton } from "@/components/ui/skeleton"
import { UndoImportDialog } from "@/components/undo-import-dialog"
import { apiFetch } from "@/lib/api-client"
import { canRetry, canUndo } from "@/lib/import-status"
import { formatAmount, toCategoryRef, type CategoryChoice, type Currency } from "@/lib/expenses"
import {
  cardName,
  dayAndMonth,
  type DuplicateDecision,
  type PossibleDuplicate,
  totalsDifference,
  type ReviewExpense,
  type ReviewGroup,
  type ReviewGroupDecision,
  type StatementImport,
  upcomingPlans,
} from "@/lib/statement-imports"
import { STATEMENT_FILE_ACCEPT } from "@/lib/statement-files"
import { requestUndoImport, uploadStatementFiles } from "@/lib/use-statement-imports"

const GASTOS_PATH = "/gastos"
const CURRENCIES: Currency[] = ["ARS", "USD"]

const LOAD_FAILED_TITLE = "No pudimos cargar la importación."
const SAVE_FAILED_MESSAGE = "No pudimos guardar la revisión. Probá otra vez."
const MISSING_GROUP_CATEGORY_MESSAGE = "Elegí un tipo de gasto para cada comercio."
const NOTHING_DECIDED_MESSAGE = "Elegí qué hacer con al menos un posible duplicado."

type Keep = DuplicateDecision["keep"]

/** Imported and hand-entered Expense ids identify a pair. */
function pairKey(pair: PossibleDuplicate): string {
  return `${pair.imported.id}:${pair.manual.id}`
}

/**
 * What the User decided for one Merchant group. A line override is
 * `undefined` while it follows the group, `null` while its picker is being
 * edited (and, if left empty, it still follows the group).
 */
interface GroupDecision {
  category: CategoryChoice | null
  remember: boolean
  overrides: Record<string, CategoryChoice | null | undefined>
}

type Load =
  | { state: "loading" }
  | { state: "error"; failure: LoadFailure }
  | { state: "ready"; statementImport: StatementImport }

/** Merchant keys can be null; React keys and maps need a string. */
function groupKey(group: ReviewGroup): string {
  return group.merchantKey === null ? "∅" : `k:${group.merchantKey}`
}

function initialDecision(group: ReviewGroup): GroupDecision {
  // A group without a Merchant key mixes Merchants: it can't become a rule.
  return { category: group.category, remember: group.merchantKey !== null, overrides: {} }
}

function sameChoice(a: CategoryChoice, b: CategoryChoice): boolean {
  if (a.source === "NEW" || b.source === "NEW") {
    return a.source === b.source && a.name.toLowerCase() === b.name.toLowerCase()
  }
  return a.source === b.source && a.id === b.id
}

function toGroupDecision(group: ReviewGroup, decision: GroupDecision): ReviewGroupDecision | null {
  if (!decision.category) return null
  const groupCategory = decision.category
  const overrides = group.expenses.flatMap((expense) => {
    const override = decision.overrides[expense.id]
    return override && !sameChoice(override, groupCategory)
      ? [{ expenseId: expense.id, category: toCategoryRef(override) }]
      : []
  })
  return {
    merchantKey: group.merchantKey,
    category: toCategoryRef(groupCategory),
    remember: decision.remember && group.merchantKey !== null,
    overrides,
  }
}

function movementsLabel(count: number): string {
  return count === 1 ? "1 movimiento" : `${count} movimientos`
}

function shortDate(isoDate: string): string {
  return new Date(isoDate).toLocaleDateString("es-AR", { timeZone: "UTC", day: "numeric", month: "short" })
}

function ErrorMessage({ message, className }: { message: string; className?: string }) {
  return (
    <p
      role="alert"
      className={cn("flex items-start gap-2 rounded-lg bg-destructive/10 px-3 py-2.5 text-sm text-destructive", className)}
    >
      <CircleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
      <span>{message}</span>
    </p>
  )
}

function BackLink() {
  return (
    <Link
      href={GASTOS_PATH}
      className="-ml-1 inline-flex items-center gap-1 self-start rounded-md px-1 py-1 text-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
    >
      <ArrowLeft aria-hidden className="size-4" />
      Gastos
    </Link>
  )
}

function ReviewHeader({ statementImport }: { statementImport: StatementImport }) {
  const { statement, summary } = statementImport
  if (!statement || !summary) return null
  const pending = summary.pendingReviewCount
  return (
    <header className="flex flex-col gap-5">
      <div className="flex flex-col gap-1">
        <BackLink />
        <h1 className="text-2xl font-semibold tracking-tight text-foreground">{statement.cardAccount.displayName}</h1>
        <p className="text-sm text-muted-foreground">
          Cierre {dayAndMonth(statement.closingDate)} · vence {dayAndMonth(statement.dueDate)} ·{" "}
          {summary.expenseCount === 1 ? "1 gasto" : `${summary.expenseCount} gastos`}
          {pending > 0 && `, ${pending} por revisar`}
        </p>
      </div>
      <div className="grid grid-cols-2 gap-3 sm:gap-4">
        {/* A peso-only Statement gets no "US$ 0,00" tile. */}
        {CURRENCIES.filter((currency) => statement.currencies.includes(currency)).map((currency) => (
          <StatTile
            key={currency}
            label={currency === "ARS" ? "En pesos" : "En dólares"}
            currency={currency}
            amount={summary.totals[currency]}
            figureTestId={`import-total-${currency}`}
          />
        ))}
      </div>
    </header>
  )
}

/**
 * "Nuevo en esta importación": what the import added besides Expenses (Card
 * Accounts, Cards, Cardholders, Upcoming Installments), and the refunds it
 * listed without recording them.
 */
function ImportNews({ statementImport }: { statementImport: StatementImport }) {
  const { created, summary } = statementImport
  const items = [
    ...created.cardAccounts.map((account) => ({ key: `account:${account.id}`, label: "Cuenta de tarjeta", value: account.displayName })),
    ...created.cards.map((card) => ({
      key: `card:${card.id}`,
      label: card.additional ? "Tarjeta adicional" : "Tarjeta",
      value: `${cardName(card)} · ${card.cardholderName}`,
    })),
    ...created.cardholders.map((cardholder) => ({ key: `holder:${cardholder.id}`, label: "Titular", value: cardholder.name })),
    ...upcomingPlans(created.upcomingInstallments).map((plan) => ({
      key: `upcoming:${plan.key}`,
      label: "Cuotas pendientes",
      value: plan.label,
    })),
  ]
  const refunds = summary?.refunds ?? []
  if (items.length === 0 && refunds.length === 0) return null

  return (
    <section aria-labelledby="import-news-title" className="flex flex-col gap-3">
      <h2 id="import-news-title" className="text-base font-semibold text-foreground">
        Nuevo en esta importación
      </h2>
      <Card className="gap-0 py-0">
        <ul className="divide-y">
          {items.map((item) => (
            <li key={item.key} className="flex items-baseline justify-between gap-4 px-5 py-3 text-sm">
              <span className="text-muted-foreground">{item.label}</span>
              <span className="min-w-0 truncate text-right font-medium text-foreground">{item.value}</span>
            </li>
          ))}
          {refunds.map((refund, index) => (
            <li key={`refund:${index}`} className="flex items-start justify-between gap-4 px-5 py-3 text-sm">
              <span className="flex min-w-0 flex-col gap-0.5">
                <span className="truncate font-medium text-foreground">{refund.merchantName}</span>
                <span className="text-xs text-muted-foreground">Devolución, no se cargó como gasto</span>
              </span>
              <span className="shrink-0 font-medium text-foreground tabular-nums">
                {formatAmount(refund.amount, refund.currency)}
              </span>
            </li>
          ))}
        </ul>
      </Card>
    </section>
  )
}

function groupTotal(group: ReviewGroup): string {
  return CURRENCIES.filter((currency) => Number(group.total[currency]) !== 0)
    .map((currency) => formatAmount(group.total[currency], currency))
    .join(" + ")
}

interface ReviewLineProps {
  expense: ReviewExpense
  idPrefix: string
  value: CategoryChoice | null
  onChange: (next: CategoryChoice | null) => void
}

function ReviewLine({ expense, idPrefix, value, onChange }: ReviewLineProps) {
  const id = `${idPrefix}-${expense.id}`
  return (
    <li className="grid grid-cols-1 gap-1.5 py-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)] sm:items-start sm:gap-4">
      <Label htmlFor={id} className="flex items-baseline justify-between gap-3 font-normal sm:pt-2.5">
        <span className="min-w-0 truncate text-muted-foreground">{shortDate(expense.occurredAt)}</span>
        <span className="shrink-0 font-medium text-foreground tabular-nums">
          {formatAmount(expense.amount, expense.currency)}
        </span>
      </Label>
      <CategoryCombobox id={id} value={value} onChange={onChange} />
    </li>
  )
}

interface ReviewGroupRowProps {
  group: ReviewGroup
  decision: GroupDecision
  invalid: boolean
  onChange: (decision: GroupDecision) => void
}

function ReviewGroupRow({ group, decision, invalid, onChange }: ReviewGroupRowProps) {
  const [expanded, setExpanded] = useState(false)
  const key = groupKey(group)
  const idPrefix = `review-${key.replace(/[^a-zA-Z0-9]/g, "-")}`
  const titleId = `${idPrefix}-title`
  const count = group.expenses.length
  const rememberable = group.merchantKey !== null

  return (
    <li>
      <div role="group" aria-labelledby={titleId} className="flex flex-col gap-4 px-5 py-4">
        <div className="flex items-start justify-between gap-4">
          <div className="flex min-w-0 flex-col gap-0.5">
            <h3 id={titleId} className="truncate text-sm font-medium text-foreground">
              {group.merchantName}
            </h3>
            <span className="text-xs text-muted-foreground">{movementsLabel(count)}</span>
          </div>
          <span className="shrink-0 text-sm font-semibold text-foreground tabular-nums">{groupTotal(group)}</span>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start sm:gap-5">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${idPrefix}-category`}>Tipo de gasto</Label>
            <CategoryCombobox
              id={`${idPrefix}-category`}
              value={decision.category}
              invalid={invalid && !decision.category}
              onChange={(category) => onChange({ ...decision, category })}
            />
          </div>
          {rememberable && (
            <Label className="flex min-h-10 items-center gap-2.5 font-normal text-foreground sm:mt-6">
              <Checkbox
                checked={decision.remember}
                onCheckedChange={(remember) => onChange({ ...decision, remember })}
              />
              Recordar para este comercio
            </Label>
          )}
        </div>

        {count > 1 && (
          <div className="flex flex-col">
            <Button
              type="button"
              variant="ghost"
              size="compact"
              className="-ml-2.5 self-start text-muted-foreground"
              aria-expanded={expanded}
              onClick={() => setExpanded((open) => !open)}
            >
              {expanded ? "Ocultar movimientos" : `Ver los ${count} movimientos`}
              <ChevronDown
                aria-hidden
                className={cn("transition-transform motion-reduce:transition-none", expanded && "rotate-180")}
              />
            </Button>
            {expanded && (
              <ul className="animate-in fade-in slide-in-from-top-1 divide-y border-t duration-150 motion-reduce:animate-none">
                {group.expenses.map((expense) => {
                  const override = decision.overrides[expense.id]
                  return (
                    <ReviewLine
                      key={expense.id}
                      expense={expense}
                      idPrefix={`${idPrefix}-line`}
                      value={override === undefined ? decision.category : override}
                      onChange={(next) =>
                        onChange({ ...decision, overrides: { ...decision.overrides, [expense.id]: next } })
                      }
                    />
                  )
                })}
              </ul>
            )}
          </div>
        )}
      </div>
    </li>
  )
}

interface DuplicateSideProps {
  label: string
  expense: ReviewExpense
  removed?: boolean
}

/** One side of a possible duplicate: what it says, when, its type and amount. */
function DuplicateSide({ label, expense, removed = false }: DuplicateSideProps) {
  const labelId = `duplicate-side-${expense.id}`
  return (
    <div
      role="group"
      aria-labelledby={labelId}
      className="flex min-w-0 flex-col gap-1 rounded-lg bg-muted/50 px-3.5 py-3"
    >
      <span id={labelId} className="truncate text-xs text-muted-foreground">
        {label}
      </span>
      <div className="flex items-baseline justify-between gap-3">
        <span
          className={cn(
            "min-w-0 truncate text-sm font-medium text-foreground",
            removed && "text-muted-foreground line-through"
          )}
        >
          {expense.detail ?? expense.category.name}
        </span>
        <span
          className={cn(
            "shrink-0 text-sm font-semibold text-foreground tabular-nums",
            removed && "text-muted-foreground line-through"
          )}
        >
          {formatAmount(expense.amount, expense.currency)}
        </span>
      </div>
      <span className="truncate text-xs text-muted-foreground">
        {shortDate(expense.occurredAt)} · {expense.category.name}
        {removed && (
          <>
            {" · "}
            <span className="font-medium text-destructive">Se va a borrar</span>
          </>
        )}
      </span>
    </div>
  )
}

interface DuplicateRowProps {
  pair: PossibleDuplicate
  viewerId: string
  keep: Keep | undefined
  onChange: (keep: Keep) => void
}

function DuplicateRow({ pair, viewerId, keep, onChange }: DuplicateRowProps) {
  const recorder = pair.manual.recordedBy.id === viewerId ? "vos" : pair.manual.recordedBy.name
  const titleId = `duplicate-${pair.imported.id}-${pair.manual.id}`
  const name = pair.imported.detail ?? pair.imported.category.name
  const choices: { value: Keep; label: string }[] = [
    { value: "IMPORTED", label: "Quedarme con el importado" },
    { value: "BOTH", label: "Son distintos" },
  ]
  return (
    <li>
      <div role="group" aria-labelledby={titleId} className="flex flex-col gap-3 px-5 py-4">
        <h3 id={titleId} className="sr-only">
          Posible duplicado de {name}
        </h3>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 sm:gap-3">
          <DuplicateSide label="Del resumen" expense={pair.imported} />
          <DuplicateSide
            label={`Cargado a mano por ${recorder}`}
            expense={pair.manual}
            removed={keep === "IMPORTED"}
          />
        </div>
        <div className="grid grid-cols-1 gap-2 sm:flex sm:justify-end">
          {choices.map((choice) => {
            const selected = keep === choice.value
            return (
              <Button
                key={choice.value}
                type="button"
                size="lg"
                variant="outline"
                aria-pressed={selected}
                className={cn(
                  "text-foreground",
                  selected &&
                    "border-primary bg-primary/10 hover:bg-primary/15 dark:border-primary dark:bg-primary/15 dark:hover:bg-primary/20"
                )}
                onClick={() => onChange(choice.value)}
              >
                {selected && <CircleCheck aria-hidden className="text-primary" />}
                {choice.label}
              </Button>
            )
          })}
        </div>
      </div>
    </li>
  )
}

interface DuplicatesSectionProps {
  duplicates: PossibleDuplicate[]
  viewerId: string
  decisions: Record<string, Keep>
  onChange: (pair: PossibleDuplicate, keep: Keep) => void
}

/**
 * "Posibles duplicados": imported Expenses that may repeat one entered by
 * hand, each beside its hand-entered twin. Undecided pairs stay for later.
 */
function DuplicatesSection({ duplicates, viewerId, decisions, onChange }: DuplicatesSectionProps) {
  return (
    <section aria-labelledby="duplicates-title" className="flex flex-col gap-3">
      <div className="flex items-baseline justify-between gap-4">
        <h2 id="duplicates-title" className="text-base font-semibold text-foreground">
          Posibles duplicados
        </h2>
        <span className="text-xs text-muted-foreground">
          {duplicates.length === 1 ? "1 gasto" : `${duplicates.length} gastos`}
        </span>
      </div>
      <Card className="gap-0 py-0">
        <ul className="divide-y">
          {duplicates.map((pair) => (
            <DuplicateRow
              key={pairKey(pair)}
              pair={pair}
              viewerId={viewerId}
              keep={decisions[pairKey(pair)]}
              onChange={(keep) => onChange(pair, keep)}
            />
          ))}
        </ul>
      </Card>
    </section>
  )
}

function ReviewSkeleton() {
  return (
    <div aria-hidden className="flex flex-col gap-8">
      <div className="flex flex-col gap-2">
        <Skeleton className="h-4 w-16" />
        <Skeleton className="h-7 w-48" />
        <Skeleton className="h-4 w-64" />
      </div>
      <div className="grid grid-cols-2 gap-3 sm:gap-4">
        <Skeleton className="h-24 rounded-xl" />
        <Skeleton className="h-24 rounded-xl" />
      </div>
      <Card className="gap-0 py-0">
        {[0, 1, 2].map((row) => (
          <div key={row} className="flex flex-col gap-4 border-b px-5 py-4 last:border-b-0">
            <div className="flex justify-between">
              <div className="flex flex-col gap-2">
                <Skeleton className="h-4 w-36" />
                <Skeleton className="h-3 w-20" />
              </div>
              <Skeleton className="h-4 w-24" />
            </div>
            <Skeleton className="h-10 w-full rounded-lg" />
          </div>
        ))}
      </Card>
    </div>
  )
}

function AllClassified() {
  return (
    <Card className="items-center gap-3 px-6 py-12 text-center">
      <CircleCheck aria-hidden className="size-8 text-primary" strokeWidth={1.5} />
      <div role="status" className="flex flex-col gap-1">
        <p className="text-sm font-medium text-foreground">Todo clasificado</p>
        <p className="text-sm text-muted-foreground">Los gastos de este resumen ya tienen su tipo.</p>
      </div>
      <Link href={GASTOS_PATH} className={cn(buttonVariants({ variant: "outline", size: "lg" }), "mt-1")}>
        Volver a Gastos
      </Link>
    </Card>
  )
}

/**
 * The totals check (ticket 03): when the extracted lines don't add up to what
 * the Statement declares, say by how much per Currency. A line may be missing.
 */
function TotalsWarning({ statementImport }: { statementImport: StatementImport }) {
  const difference = totalsDifference(statementImport)
  if (!difference) return null
  return (
    <div
      role="status"
      className={cn(cardSurface, "flex items-start gap-3 px-4 py-3 text-sm")}
    >
      <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0 text-warning" />
      <div className="flex flex-col gap-0.5 text-foreground">
        <p className="font-medium">Lo que leímos no suma lo mismo que el resumen.</p>
        <p className="tabular-nums">{difference}</p>
        <p className="text-muted-foreground">Compará los gastos con el resumen: puede faltar algún movimiento.</p>
      </div>
    </div>
  )
}

function Undone() {
  return (
    <Card className="items-center gap-3 px-6 py-12 text-center">
      <Undo2 aria-hidden className="size-8 text-muted-foreground" strokeWidth={1.5} />
      <div role="status" className="flex flex-col gap-1">
        <p className="text-sm font-medium text-foreground">Deshiciste esta importación</p>
        <p className="max-w-prose text-sm text-muted-foreground">
          Sus gastos se borraron. Si querés, podés volver a importar el resumen desde Gastos.
        </p>
      </div>
      <Link href={GASTOS_PATH} className={cn(buttonVariants({ variant: "outline", size: "lg" }), "mt-1")}>
        Volver a Gastos
      </Link>
    </Card>
  )
}

function StillReading() {
  return (
    <Card className="items-center gap-3 px-6 py-12 text-center">
      <Info aria-hidden className="size-8 text-muted-foreground" strokeWidth={1.5} />
      <p role="status" className="max-w-prose text-sm text-muted-foreground">
        Todavía estamos leyendo este resumen. Volvé en un rato.
      </p>
      <Link href={GASTOS_PATH} className={cn(buttonVariants({ variant: "outline", size: "lg" }), "mt-1")}>
        Volver a Gastos
      </Link>
    </Card>
  )
}

/**
 * A failed import (DESIGN.md, "States"): what happened, why, and the way out.
 * The file is never kept (ADR 0008), so "Reintentar" opens the picker to
 * upload it again and goes back to Gastos, where its status card shows.
 */
function ImportFailed({ statementImport }: { statementImport: StatementImport }) {
  const router = useRouter()
  const inputRef = useRef<HTMLInputElement>(null)
  const [uploading, setUploading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function upload(files: File[]) {
    if (files.length === 0) return
    setUploading(true)
    setError(null)
    const failure = await uploadStatementFiles(files)
    setUploading(false)
    if (failure) setError(failure)
    else router.push(GASTOS_PATH)
  }

  return (
    <Card className="items-center gap-4 px-6 py-12 text-center">
      <div role="alert" className="flex flex-col items-center gap-3">
        <CircleAlert aria-hidden className="size-8 text-destructive" strokeWidth={1.5} />
        <div className="flex max-w-full flex-col gap-1">
          <p className="text-sm font-medium text-foreground">No pudimos importar el resumen</p>
          <p className="truncate text-xs text-muted-foreground">{statementImport.fileName}</p>
          <p className="mt-1 max-w-prose text-sm text-muted-foreground">
            {statementImport.failureReason ?? "Probá subirlo otra vez."}
          </p>
        </div>
        <Button type="button" size="lg" className="mt-1" disabled={uploading} onClick={() => inputRef.current?.click()}>
          {uploading ? "Subiendo…" : "Reintentar"}
        </Button>
      </div>
      <input
        ref={inputRef}
        type="file"
        multiple
        accept={STATEMENT_FILE_ACCEPT}
        aria-label="Elegir resumen en PDF o capturas"
        className="sr-only"
        tabIndex={-1}
        onChange={(event) => {
          const files = Array.from(event.target.files ?? [])
          event.target.value = ""
          void upload(files)
        }}
      />
      {error && <ErrorMessage message={error} className="text-left" />}
      <Link href={GASTOS_PATH} className={buttonVariants({ variant: "ghost", size: "lg" })}>
        Volver a Gastos
      </Link>
    </Card>
  )
}

/**
 * "Revisión de importación": the Statement's header and totals, what the
 * import added, its Pending Review Expenses grouped by Merchant, each
 * classified once with "Recordar para este comercio" on by default and
 * per-line overrides behind a disclosure, and its possible duplicates of
 * hand-entered Expenses. Every decision goes in one "Guardar revisión" batch.
 */
export function StatementImportReview({ statementImportId, viewerId }: { statementImportId: string; viewerId: string }) {
  const router = useRouter()
  const [load, setLoad] = useState<Load>({ state: "loading" })
  const [reloadKey, setReloadKey] = useState(0)
  const [decisions, setDecisions] = useState<Record<string, GroupDecision>>({})
  const [duplicateDecisions, setDuplicateDecisions] = useState<Record<string, Keep>>({})
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    async function fetchImport() {
      const loaded = await loadJson<StatementImport>(() => apiFetch(`/api/statement-imports/${statementImportId}`))
      if (cancelled) return
      setLoad("failure" in loaded ? { state: "error", failure: loaded.failure } : { state: "ready", statementImport: loaded.data })
    }
    void fetchImport()
    return () => {
      cancelled = true
    }
  }, [statementImportId, reloadKey])

  if (load.state === "loading") {
    return (
      <ReviewPage>
        <ReviewSkeleton />
      </ReviewPage>
    )
  }

  if (load.state === "error") {
    return (
      <ReviewPage>
        <BackLink />
        <LoadError
          title={LOAD_FAILED_TITLE}
          failure={load.failure}
          onRetry={() => {
            setLoad({ state: "loading" })
            setReloadKey((key) => key + 1)
          }}
        />
      </ReviewPage>
    )
  }

  const { statementImport } = load
  const groups = statementImport.review?.groups ?? []
  const duplicates = statementImport.review?.duplicates ?? []
  const somethingToReview = groups.length > 0 || duplicates.length > 0
  const decisionOf = (group: ReviewGroup) => decisions[groupKey(group)] ?? initialDecision(group)

  if (statementImport.undoneAt) {
    return (
      <ReviewPage>
        <BackLink />
        <Undone />
      </ReviewPage>
    )
  }

  if (!statementImport.statement) {
    return (
      <ReviewPage>
        <BackLink />
        {canRetry(statementImport) ? <ImportFailed statementImport={statementImport} /> : <StillReading />}
      </ReviewPage>
    )
  }

  async function undo(): Promise<string | null> {
    const failure = await requestUndoImport(statementImportId)
    if (!failure) router.push(GASTOS_PATH)
    return failure
  }

  async function save() {
    const batch = groups.map((group) => toGroupDecision(group, decisionOf(group)))
    if (batch.some((decision) => decision === null)) {
      setSaveError(MISSING_GROUP_CATEGORY_MESSAGE)
      return
    }
    const duplicateBatch: DuplicateDecision[] = duplicates.flatMap((pair) => {
      const keep = duplicateDecisions[pairKey(pair)]
      return keep ? [{ importedExpenseId: pair.imported.id, manualExpenseId: pair.manual.id, keep }] : []
    })
    if (groups.length === 0 && duplicateBatch.length === 0) {
      setSaveError(NOTHING_DECIDED_MESSAGE)
      return
    }
    setSaving(true)
    setSaveError(null)
    try {
      const response = await apiFetch(`/api/statement-imports/${statementImportId}/review`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ groups: batch, duplicates: duplicateBatch }),
      })
      if (!response.ok) {
        setSaveError(SAVE_FAILED_MESSAGE)
        return
      }
      const reviewed = (await response.json()) as StatementImport
      setDecisions({})
      setDuplicateDecisions({})
      setLoad({ state: "ready", statementImport: reviewed })
    } catch {
      setSaveError(SAVE_FAILED_MESSAGE)
    } finally {
      setSaving(false)
    }
  }

  return (
    <ReviewPage>
      <ReviewHeader statementImport={statementImport} />

      <TotalsWarning statementImport={statementImport} />

      {!somethingToReview && <AllClassified />}

      {groups.length > 0 && (
        <section aria-labelledby="pending-title" className="flex flex-col gap-3">
          <div className="flex items-baseline justify-between gap-4">
            <h2 id="pending-title" className="text-base font-semibold text-foreground">
              Por revisar
            </h2>
            <span className="text-xs text-muted-foreground">
              {groups.length === 1 ? "1 comercio" : `${groups.length} comercios`}
            </span>
          </div>
          <Card className="gap-0 py-0">
            <ul className="divide-y">
              {groups.map((group) => (
                <ReviewGroupRow
                  key={groupKey(group)}
                  group={group}
                  decision={decisionOf(group)}
                  invalid={saveError === MISSING_GROUP_CATEGORY_MESSAGE}
                  onChange={(decision) => {
                    setDecisions((previous) => ({ ...previous, [groupKey(group)]: decision }))
                    if (saveError === MISSING_GROUP_CATEGORY_MESSAGE && decision.category) setSaveError(null)
                  }}
                />
              ))}
            </ul>
          </Card>
        </section>
      )}

      {duplicates.length > 0 && (
        <DuplicatesSection
          duplicates={duplicates}
          viewerId={viewerId}
          decisions={duplicateDecisions}
          onChange={(pair, keep) => {
            setDuplicateDecisions((previous) => ({ ...previous, [pairKey(pair)]: keep }))
            if (saveError === NOTHING_DECIDED_MESSAGE) setSaveError(null)
          }}
        />
      )}

      <ImportNews statementImport={statementImport} />

      {somethingToReview && (
        <div className="sticky bottom-0 z-10 -mx-4 mt-auto flex flex-col gap-3 border-t bg-background/90 px-4 py-3 backdrop-blur sm:static sm:mx-0 sm:border-t-0 sm:bg-transparent sm:px-0 sm:py-0 sm:backdrop-blur-none">
          {saveError && <ErrorMessage message={saveError} />}
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Link href={GASTOS_PATH} className={buttonVariants({ variant: "ghost", size: "lg" })}>
              Dejar para después
            </Link>
            <Button type="button" size="lg" disabled={saving} onClick={() => void save()}>
              {saving ? "Guardando…" : "Guardar revisión"}
            </Button>
          </div>
        </div>
      )}

      {canUndo(statementImport) && (
        <div className={cn("flex border-t pt-4", !somethingToReview && "mt-auto")}>
          <UndoImportDialog
            label="Deshacer importación"
            expenseCount={statementImport.summary?.expenseCount ?? 0}
            hasPayment={statementImport.hasPayment}
            onUndo={undo}
          />
        </div>
      )}
    </ReviewPage>
  )
}

function ReviewPage({ children }: { children: React.ReactNode }) {
  return (
    <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-8 px-4 py-8 sm:px-6 lg:py-10">{children}</main>
  )
}
