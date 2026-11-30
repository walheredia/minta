import { LoadError } from "@/components/load-error"
import { StatTile } from "@/components/stat-tile"
import { Card } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import type { Currency } from "@/lib/expenses"
import type { ExpenseSummaryState } from "@/lib/use-expense-summary"

const TILES: { currency: Currency; label: string }[] = [
  { currency: "ARS", label: "Gastado en pesos" },
  { currency: "USD", label: "Gastado en dólares" },
]

function monthCount(count: number): string {
  return count === 0 ? "Ningún gasto este mes" : count === 1 ? "1 gasto este mes" : `${count} gastos este mes`
}

/** Matches `StatTile`: overline and badge, the figure, the meta line. */
function TileSkeleton() {
  return (
    <Card aria-hidden className="min-w-0 gap-2 px-5 py-4 sm:gap-3 sm:py-5">
      <div className="flex items-center justify-between gap-2">
        <Skeleton className="h-3 w-28" />
        <Skeleton className="h-5 w-10 rounded-full" />
      </div>
      <Skeleton className="h-8 w-40 sm:h-9" />
      {/* As tall as the meta line, so the figures don't shift when they land. */}
      <div className="flex h-4 items-center">
        <Skeleton className="h-3 w-24" />
      </div>
    </Card>
  )
}

interface MonthSummaryTilesProps {
  state: ExpenseSummaryState
  onRetry: () => void
}

/**
 * This month's spending, one tile per Currency side by side: ARS and USD
 * are never added up or converted (ADR 0002). The figures come from the
 * server, so they hold however much of the history is loaded.
 */
export function MonthSummaryTiles({ state, onRetry }: MonthSummaryTilesProps) {
  if (state.status === "failed") {
    return <LoadError title="No pudimos cargar los totales del mes." failure={state.failure} onRetry={onRetry} />
  }

  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
      {TILES.map(({ currency, label }) =>
        state.status === "loading" ? (
          <TileSkeleton key={currency} />
        ) : (
          <StatTile
            key={currency}
            label={label}
            currency={currency}
            amount={state.summary.currencies[currency].total}
            figureTestId={`total-${currency}`}
            meta={monthCount(state.summary.currencies[currency].count)}
          />
        )
      )}
    </div>
  )
}
