"use client"

import { CircleAlert } from "lucide-react"
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { ExpenseForm } from "@/components/expense-form"
import { ExpenseList } from "@/components/expense-list"
import { FileDropZone } from "@/components/file-drop-zone"
import { MonthSummaryTiles } from "@/components/month-summary-tiles"
import { ImportStatementButton } from "@/components/import-statement-button"
import { PendingReviewNotice } from "@/components/pending-review-notice"
import { StatementImportCards } from "@/components/statement-import-cards"
import { apiFetch } from "@/lib/api-client"
import { useExpenseHistory } from "@/lib/use-expense-history"
import { useExpenseSummary } from "@/lib/use-expense-summary"
import { useStatementImports } from "@/lib/use-statement-imports"
import type { Expense, ExpenseInput } from "@/lib/expenses"

// Owns the client-side state for the `/gastos` screen: the history, a page
// at a time, and the month summary, kept in sync with what the User adds,
// edits, deletes and imports.
interface ExpensesManagerProps {
  /** The signed-in User's id, so the list can tell their Expenses from other members'. */
  viewerId: string
  /** How often the import status cards poll while a Statement is being read. Overridable for tests. */
  importPollIntervalMs?: number
}

export function ExpensesManager({ viewerId, importPollIntervalMs }: ExpensesManagerProps) {
  const history = useExpenseHistory()
  const expenses = history.items
  // Declared after the history so the list is requested first.
  const summary = useExpenseSummary()
  const refreshSummary = summary.refresh
  const reloadHistory = history.reload

  const statementImports = useStatementImports({
    // An import just recorded (or undid) Expenses: start the history over
    // from the first page and fetch the totals again, without skeletons.
    onImported: () => {
      void reloadHistory()
      void refreshSummary()
    },
    pollIntervalMs: importPollIntervalMs,
  })

  function handleCreated(expense: Expense) {
    history.upsert(expense)
    void refreshSummary()
  }

  async function handleEdit(id: string, payload: ExpenseInput): Promise<Expense | null> {
    try {
      const response = await apiFetch(`/api/expenses/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      })

      if (!response.ok) return null

      const updated = (await response.json()) as Expense
      history.upsert(updated)
      void refreshSummary()
      return updated
    } catch {
      return null
    }
  }

  async function handleDelete(id: string): Promise<boolean> {
    try {
      const response = await apiFetch(`/api/expenses/${id}`, { method: "DELETE" })

      if (!response.ok) return false

      history.remove(id)
      void refreshSummary()
      return true
    } catch {
      return false
    }
  }

  // The pending notice counts again whenever the set of pending Expenses
  // loaded here changes (an import landed, an edit reviewed one).
  const pendingReviewKey = expenses
    .filter((expense) => expense.pendingReview)
    .map((expense) => expense.id)
    .join(",")

  const monthLabel = new Date().toLocaleDateString("es-AR", { month: "long", year: "numeric" })

  return (
    <main className="mx-auto flex w-full max-w-5xl flex-col gap-8 px-4 py-8 sm:px-6 lg:py-10">
      <FileDropZone
        title="Soltá el resumen para importarlo"
        hint="PDF o capturas · hasta 5 archivos"
        onFiles={(files) => void statementImports.upload(files)}
        refusal={statementImports.quotaNotice?.exhausted ? statementImports.quotaNotice.message : null}
      />
      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex flex-col gap-1">
            <h1 className="text-2xl font-semibold tracking-tight text-foreground">Gastos</h1>
            <p suppressHydrationWarning className="text-sm text-muted-foreground first-letter:uppercase">
              {monthLabel}
            </p>
          </div>
          <ImportStatementButton
            inputRef={statementImports.inputRef}
            uploading={statementImports.uploading}
            showNote={statementImports.showNote}
            quotaNotice={statementImports.quotaNotice}
            onFilesPicked={(files) => void statementImports.upload(files)}
          />
        </div>

        {statementImports.uploadError && (
          <p
            role="alert"
            className="flex items-start gap-2 rounded-lg bg-destructive/10 px-3 py-2.5 text-sm text-destructive"
          >
            <CircleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
            <span>{statementImports.uploadError}</span>
          </p>
        )}
      </div>

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        {/* Status cards come first so, on mobile, they sit right under the
            import button instead of below the add form; on desktop they
            head the list column. */}
        <StatementImportCards
          className="lg:col-start-1"
          imports={statementImports.imports}
          onDismiss={statementImports.dismiss}
          onRetry={statementImports.openPicker}
          onUndo={statementImports.undo}
          onSubmitPassword={statementImports.submitPassword}
        />

        <aside className="lg:sticky lg:top-20 lg:col-start-2 lg:row-span-2 lg:row-start-1">
          <Card>
            <CardHeader>
              <CardTitle className="font-semibold">Nuevo gasto</CardTitle>
            </CardHeader>
            <CardContent>
              <ExpenseForm onCreated={handleCreated} />
            </CardContent>
          </Card>
        </aside>

        <div className="flex min-w-0 flex-col gap-6 lg:col-start-1">
          {history.loadError && (
            <p
              role="alert"
              className="flex items-start gap-2 rounded-lg bg-destructive/10 px-3 py-2.5 text-sm text-destructive"
            >
              <CircleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
              <span>{history.loadError}</span>
            </p>
          )}

          {/* Counts across every import, so it stays even beside a "Lista
              para revisar" status card (spec, Gastos). */}
          <PendingReviewNotice refreshKey={pendingReviewKey} />

          <MonthSummaryTiles state={summary.state} onRetry={summary.retry} />

          <ExpenseList
            viewerId={viewerId}
            totalCount={summary.state.status === "loaded" ? summary.state.summary.totalCount : null}
            expenses={expenses}
            loading={history.loading}
            hasMore={history.hasMore}
            loadingMore={history.loadingMore}
            loadMoreFailed={history.loadMoreFailed}
            reachedEnd={history.reachedEnd}
            onLoadMore={() => void history.loadMore()}
            onEdit={handleEdit}
            onDelete={handleDelete}
          />
        </div>
      </div>
    </main>
  )
}
