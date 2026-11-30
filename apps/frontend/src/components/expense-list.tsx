"use client"

import { useEffect, useRef, useState, type FormEvent } from "react"
import { CircleAlert, CircleDot, Pencil, ReceiptText, Trash2, UserRound } from "lucide-react"
import {
  ExpenseClassificationFields,
  useExpenseClassification,
} from "@/components/expense-classification-fields"
import { LoadError, type LoadFailure } from "@/components/load-error"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select } from "@/components/ui/select"
import { Skeleton } from "@/components/ui/skeleton"
import { cn } from "@/lib/utils"
import { MISSING_CATEGORY_MESSAGE, expenseCount, formatAmount, hasRememberableMerchant } from "@/lib/expenses"
import type { Currency, Expense, ExpenseInput } from "@/lib/expenses"
import type { HistoryPagination } from "@/lib/use-expense-history"

interface ExpenseListProps {
  expenses: Expense[]
  onEdit: (id: string, payload: ExpenseInput) => Promise<Expense | null>
  onDelete: (id: string) => Promise<boolean>
  /** "Today", for dating rows (the current year is left out). Overridable for tests. */
  referenceDate?: Date
  /** True while the initial list is being fetched: renders skeletons instead of the empty state. */
  loading?: boolean
  /** The signed-in User: their own Expenses don't name who recorded them. */
  viewerId: string
  /** The Household's number of Expenses, for the header; null while unknown. */
  totalCount?: number | null
  /** The end of the list: more pages, the next one loading or failed, or nothing left. */
  pagination?: HistoryPagination
  /** Why the history didn't load, if it didn't; shown in place of the empty state. */
  loadFailure?: LoadFailure | null
  /** Loads the history again after `loadFailure`. */
  onRetry?: () => void
}

const NO_PAGINATION: HistoryPagination = {
  hasMore: false,
  loadingMore: false,
  loadMoreFailure: null,
  reachedEnd: false,
  onLoadMore: () => {},
}

function toDateInputValue(occurredAt: string): string {
  return occurredAt.slice(0, 10)
}

interface EditExpenseFormProps {
  expense: Expense
  onSave: (payload: ExpenseInput) => Promise<void>
  onCancel: () => void
}

// Inline edit form rendered in place of a list row. Only the classification
// fields are shared with `ExpenseForm` (the add form): the two otherwise have
// different lifecycles (pre-filled + save/cancel vs. empty + submit/reset).
function EditExpenseForm({ expense, onSave, onCancel }: EditExpenseFormProps) {
  const [amount, setAmount] = useState(expense.amount)
  const [currency, setCurrency] = useState<Currency>(expense.currency)
  const classification = useExpenseClassification({
    category: expense.category,
    detail: expense.detail ?? "",
  })
  const [occurredAt, setOccurredAt] = useState(toDateInputValue(expense.occurredAt))
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  // Only imported Expenses have a Merchant whose rule can be updated. Off by
  // default: editing one line shouldn't silently reclassify the Merchant.
  const offerRemember = hasRememberableMerchant(expense)
  const [rememberForMerchant, setRememberForMerchant] = useState(false)

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()

    const classificationPayload = classification.toPayload()
    if (!classificationPayload) {
      setError(MISSING_CATEGORY_MESSAGE)
      return
    }

    setSaving(true)
    setError(null)

    try {
      await onSave({
        amount,
        currency,
        ...classificationPayload,
        occurredAt,
        ...(offerRemember ? { rememberForMerchant } : {}),
      })
    } catch {
      setError("No pudimos guardar los cambios. Probá otra vez.")
      setSaving(false)
    }
  }

  return (
    <form
      noValidate
      onSubmit={handleSubmit}
      aria-label="Editar gasto"
      className="grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1fr)_6.5rem_minmax(0,1.3fr)]"
    >
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`edit-amount-${expense.id}`}>Monto</Label>
        <Input
          id={`edit-amount-${expense.id}`}
          name="amount"
          type="number"
          inputMode="decimal"
          step="0.01"
          className="tabular-nums"
          value={amount}
          onChange={(event) => setAmount(event.target.value)}
        />
      </div>

      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`edit-currency-${expense.id}`}>Moneda</Label>
        <Select
          id={`edit-currency-${expense.id}`}
          name="currency"
          value={currency}
          onChange={(event) => setCurrency(event.target.value as Currency)}
        >
          <option value="ARS">ARS</option>
          <option value="USD">USD</option>
        </Select>
      </div>

      <ExpenseClassificationFields
        idPrefix={`edit-${expense.id}`}
        classification={classification}
        categoryInvalid={error === MISSING_CATEGORY_MESSAGE}
        onCategoryChosen={() => {
          if (error === MISSING_CATEGORY_MESSAGE) setError(null)
        }}
        detailClassName="sm:col-span-2"
      />

      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`edit-occurred-at-${expense.id}`}>Fecha</Label>
        <Input
          id={`edit-occurred-at-${expense.id}`}
          name="occurredAt"
          type="date"
          value={occurredAt}
          onChange={(event) => setOccurredAt(event.target.value)}
        />
      </div>

      {offerRemember && (
        <Label className="flex min-h-10 items-center gap-2.5 font-normal text-foreground sm:col-span-full">
          <Checkbox checked={rememberForMerchant} onCheckedChange={setRememberForMerchant} />
          Recordar para este comercio
        </Label>
      )}

      {error && (
        <p
          role="alert"
          className="flex items-start gap-2 rounded-lg bg-destructive/10 px-3 py-2.5 text-sm text-destructive sm:col-span-full"
        >
          <CircleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
          <span>{error}</span>
        </p>
      )}

      <div className="flex justify-end gap-2 sm:col-span-full">
        <Button type="button" variant="ghost" onClick={onCancel} disabled={saving}>
          Cancelar
        </Button>
        <Button type="submit" disabled={saving}>
          {saving ? "Guardando…" : "Guardar"}
        </Button>
      </div>
    </form>
  )
}

/**
 * The person behind an Expense, when it isn't the viewer: the Cardholder who
 * spent an imported Expense, else the member who recorded it.
 */
function personOf(expense: Expense, viewerId: string): { name: string; role: "spent" | "recorded" } | null {
  if (expense.cardholder) {
    return expense.cardholder.userId === viewerId ? null : { name: expense.cardholder.name, role: "spent" }
  }
  return expense.recordedBy.id === viewerId ? null : { name: expense.recordedBy.name, role: "recorded" }
}

/** "20 ene" for this year, "24 dic 2025" for an earlier one. */
function listDate(occurredAt: string, referenceDate: Date = new Date()): string {
  const date = new Date(occurredAt)
  const dayAndMonth = date.toLocaleDateString("es-AR", { timeZone: "UTC", day: "numeric", month: "short" }).replace(/\.$/, "")
  return date.getUTCFullYear() === referenceDate.getUTCFullYear()
    ? dayAndMonth
    : `${dayAndMonth} ${date.getUTCFullYear()}`
}

// Names the person behind an Expense. Only rendered when it isn't the viewer,
// so a one-person Household entering Expenses by hand never sees it. It
// shows the first name only, so the Merchant beside it stays readable.
function PersonChip({ expense, viewerId }: { expense: Expense; viewerId: string }) {
  const person = personOf(expense, viewerId)
  if (!person) return null
  const { name, role } = person
  const firstName = name.trim().split(/\s+/)[0]
  return (
    <span
      title={name}
      className="inline-flex max-w-24 shrink-0 items-center gap-1 rounded-full bg-muted px-1.5 leading-4 font-medium text-foreground/80"
    >
      <UserRound aria-hidden className="size-3 shrink-0" />
      <span className="sr-only">{`${role === "spent" ? "Lo gastó" : "Lo cargó"} ${name}`}</span>
      <span aria-hidden className="truncate">
        {firstName}
      </span>
    </span>
  )
}

// An imported Expense whose category is a best guess (GLOSSARY "Pending
// Review"). Told by text, not color alone.
function PendingReviewBadge() {
  return (
    <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-primary/10 px-1.5 py-0.5 text-xs leading-4 font-medium text-primary ring-1 ring-primary/20">
      <CircleDot aria-hidden className="size-3" />
      Por revisar
    </span>
  )
}

function CurrencyBadge({ currency }: { currency: Currency }) {
  return (
    <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground">
      {currency}
    </span>
  )
}

function ListSkeleton({ className }: { className?: string }) {
  return (
    <div aria-hidden className={cn("divide-y", className)}>
      {[0, 1, 2].map((row) => (
        <div key={row} className="flex items-center justify-between gap-4 px-5 py-4">
          <div className="flex flex-col gap-2">
            <Skeleton className="h-4 w-40 dark:bg-foreground/10" />
            <Skeleton className="h-3 w-20 dark:bg-foreground/10" />
          </div>
          <Skeleton className="h-4 w-24 dark:bg-foreground/10" />
        </div>
      ))}
    </div>
  )
}

/**
 * Calls `onVisible` when the end of the list comes near the bottom of the
 * history's own scroll area (`root`), but only once the User has scrolled
 * it: when the first page fits without scrolling, the history stays at one
 * page with "Ver más gastos" instead of loading everything on arrival. The
 * observer is recreated whenever `itemCount` changes, so a page too short to
 * push the sentinel away asks for the next one too (after that first scroll).
 */
function EndOfListSentinel({
  onVisible,
  itemCount,
  root,
}: {
  onVisible: () => void
  itemCount: number
  root: HTMLElement | null
}) {
  const ref = useRef<HTMLDivElement>(null)
  const onVisibleRef = useRef(onVisible)
  const inView = useRef(false)
  const scrolled = useRef(false)
  useEffect(() => {
    onVisibleRef.current = onVisible
  })

  useEffect(() => {
    if (!root) return
    function onScroll() {
      scrolled.current = true
      if (inView.current) onVisibleRef.current()
    }
    root.addEventListener("scroll", onScroll, { passive: true })
    return () => root.removeEventListener("scroll", onScroll)
  }, [root])

  useEffect(() => {
    const target = ref.current
    if (!target || !root || typeof IntersectionObserver === "undefined") return
    const observer = new IntersectionObserver(
      (entries) => {
        inView.current = entries.some((entry) => entry.isIntersecting)
        if (inView.current && scrolled.current) onVisibleRef.current()
      },
      { root, rootMargin: "0px 0px 150px 0px" }
    )
    observer.observe(target)
    return () => observer.disconnect()
  }, [itemCount, root])

  return <div ref={ref} aria-hidden className="h-px" />
}

// The end of the history: placeholders while the next page loads, a retry
// when it failed, "Ver más gastos" while more exist, and a quiet line once
// nothing is left.
function ListFooter({
  itemCount,
  scrollRoot,
  pagination: { hasMore, loadingMore, loadMoreFailure, reachedEnd, onLoadMore },
}: {
  itemCount: number
  scrollRoot: HTMLElement | null
  pagination: HistoryPagination
}) {
  if (loadMoreFailure) {
    return (
      <div className="border-t p-3">
        <LoadError title="No pudimos cargar más gastos." failure={loadMoreFailure} onRetry={onLoadMore} />
      </div>
    )
  }

  if (hasMore) {
    return (
      <>
        <EndOfListSentinel onVisible={onLoadMore} itemCount={itemCount} root={scrollRoot} />
        {/* While the next page loads the skeletons are the indicator. */}
        {loadingMore ? (
          <div role="status" aria-label="Cargando más gastos" className="border-t">
            <ListSkeleton />
          </div>
        ) : (
          <div className="border-t p-2">
            <Button
              type="button"
              variant="ghost"
              size="compact"
              className="w-full text-muted-foreground"
              onClick={onLoadMore}
            >
              Ver más gastos
            </Button>
          </div>
        )}
      </>
    )
  }

  return reachedEnd ? (
    <p className="border-t px-5 py-4 text-center text-xs text-muted-foreground">No hay más gastos</p>
  ) : null
}

function EmptyState() {
  return (
    <div className="flex flex-col items-center gap-3 px-6 py-14 text-center">
      <ReceiptText aria-hidden className="size-8 text-muted-foreground/60" strokeWidth={1.5} />
      <div className="flex flex-col gap-1">
        <p className="text-sm font-medium text-foreground">Todavía no cargaste ningún gasto.</p>
        <p className="text-sm text-muted-foreground">Empezá por lo último que pagaste.</p>
      </div>
    </div>
  )
}

// The Household's history ("Historial"), newest first, with inline edit
// and delete.
export function ExpenseList({
  expenses,
  onEdit,
  onDelete,
  referenceDate,
  loading = false,
  viewerId,
  totalCount,
  pagination = NO_PAGINATION,
  loadFailure = null,
  onRetry = () => {},
}: ExpenseListProps) {
  const [scrollRoot, setScrollRoot] = useState<HTMLDivElement | null>(null)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [confirmingDeleteId, setConfirmingDeleteId] = useState<string | null>(null)
  const [deleteError, setDeleteError] = useState<string | null>(null)

  async function handleSave(expense: Expense, payload: ExpenseInput) {
    const updated = await onEdit(expense.id, payload)
    if (updated) {
      setEditingId(null)
    } else {
      throw new Error("edit failed")
    }
  }

  async function handleConfirmDelete(id: string) {
    const deleted = await onDelete(id)
    if (deleted) {
      setConfirmingDeleteId(null)
      setDeleteError(null)
    } else {
      setDeleteError("No pudimos eliminar el gasto. Probá otra vez.")
    }
  }

  return (
    <Card className="gap-0 py-0">
      <div className="flex items-center justify-between border-b px-5 py-3.5">
        <h2 id="expense-history-title" className="text-sm font-semibold text-foreground">
          Historial
        </h2>
        {!loading && totalCount != null && totalCount > 0 && (
          <span className="text-xs text-muted-foreground tabular-nums">
            {expenseCount(totalCount)}
          </span>
        )}
      </div>

      {/* The history scrolls inside its card, so its header and the rest of
          the page stay put; focusable so the keyboard can scroll it.
          `relative` keeps absolutely positioned descendants (the person
          chip's sr-only full name) inside the scroll area: otherwise they
          sit at their place in the full list and stretch the page. */}
      <div
        ref={setScrollRoot}
        role="region"
        aria-labelledby="expense-history-title"
        tabIndex={0}
        className="relative max-h-(--history-max-height) overflow-y-auto overscroll-contain rounded-b-xl outline-none focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset"
      >
        {loadFailure && (
          <div className="p-3">
            <LoadError title="No pudimos cargar tus gastos." failure={loadFailure} onRetry={onRetry} />
          </div>
        )}

        {loading ? (
          <ListSkeleton />
        ) : expenses.length === 0 ? (
          !loadFailure && <EmptyState />
        ) : (
          <ul aria-labelledby="expense-history-title" className="divide-y">
            {expenses.map((expense) => (
              <li key={expense.id} className="group/row">
                {editingId === expense.id ? (
                  <div className="bg-muted/40 px-5 py-4">
                    <EditExpenseForm
                      expense={expense}
                      onSave={(payload) => handleSave(expense, payload)}
                      onCancel={() => setEditingId(null)}
                    />
                  </div>
                ) : (
                  <div className="flex flex-col gap-3 px-5 py-3.5 transition-colors hover:bg-muted/40">
                    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 sm:grid-cols-[minmax(0,1fr)_auto_auto]">
                      <span className="col-start-1 row-start-1 flex min-w-0 items-center gap-2">
                        <span className="truncate text-sm font-medium text-foreground">{expense.category.name}</span>
                        {expense.pendingReview && <PendingReviewBadge />}
                      </span>
                      {/* Below sm the meta line also takes the amount column's width, minus room for the row actions. */}
                      <span className="col-start-1 row-start-2 flex min-w-0 items-baseline gap-1.5 text-xs text-muted-foreground max-sm:col-end-3 max-sm:pr-18">
                        <PersonChip expense={expense} viewerId={viewerId} />
                        {expense.detail && (
                          <>
                            {/* Wraps to a second line before truncating, so a Merchant stays readable on phones. */}
                            <span className="line-clamp-2 min-w-0 wrap-break-word">{expense.detail}</span>
                            <span aria-hidden>·</span>
                          </>
                        )}
                        <span className="shrink-0 whitespace-nowrap tabular-nums">
                          {listDate(expense.occurredAt, referenceDate)}
                        </span>
                      </span>
                      <div className="col-start-2 row-start-1 flex items-center justify-self-end gap-2 sm:row-span-2 sm:gap-3">
                        <span className="text-sm font-semibold whitespace-nowrap text-foreground tabular-nums">
                          {formatAmount(expense.amount, expense.currency)}
                        </span>
                        <CurrencyBadge currency={expense.currency} />
                      </div>
                      {confirmingDeleteId !== expense.id && (
                        <div className="col-start-2 row-start-2 -mr-2 flex justify-self-end transition-opacity sm:col-start-3 sm:row-span-2 sm:row-start-1 sm:mr-0 pointer-fine:opacity-0 pointer-fine:group-hover/row:opacity-100 pointer-fine:group-focus-within/row:opacity-100">
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="max-sm:-my-1.5 max-sm:size-10"
                            aria-label={`Editar ${expense.category.name}`}
                            onClick={() => setEditingId(expense.id)}
                          >
                            <Pencil />
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="hover:bg-destructive/10 hover:text-destructive max-sm:-my-1.5 max-sm:size-10"
                            aria-label={`Eliminar ${expense.category.name}`}
                            onClick={() => {
                              setConfirmingDeleteId(expense.id)
                              setDeleteError(null)
                            }}
                          >
                            <Trash2 />
                          </Button>
                        </div>
                      )}
                    </div>

                    {confirmingDeleteId === expense.id && (
                      <div className="flex flex-col gap-3 rounded-lg bg-destructive/5 p-3 ring-1 ring-destructive/20 sm:flex-row sm:items-center sm:justify-between">
                        <div className="flex flex-col gap-1">
                          <p className="text-sm text-foreground">
                            ¿Seguro que querés eliminar este gasto?
                          </p>
                          {deleteError && (
                            <p role="alert" className="flex items-center gap-1.5 text-sm text-destructive">
                              <CircleAlert aria-hidden className="size-4 shrink-0" />
                              {deleteError}
                            </p>
                          )}
                        </div>
                        <div className="flex shrink-0 gap-2">
                          <Button
                            type="button"
                            variant="ghost"
                            onClick={() => {
                              setConfirmingDeleteId(null)
                              setDeleteError(null)
                            }}
                          >
                            Cancelar
                          </Button>
                          <Button
                            type="button"
                            variant="destructive"
                            onClick={() => handleConfirmDelete(expense.id)}
                          >
                            Sí, eliminar
                          </Button>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}

        {!loading && expenses.length > 0 && (
          <ListFooter itemCount={expenses.length} scrollRoot={scrollRoot} pagination={pagination} />
        )}
      </div>
    </Card>
  )
}
