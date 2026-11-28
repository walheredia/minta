import type { ReactNode } from "react"
import { Card } from "@/components/ui/card"
import { formatAmount, type Currency } from "@/lib/expenses"

interface StatTileProps {
  /** The overline: what the figure is ("Total del mes", "En pesos"). */
  label: string
  currency: Currency
  amount: string | number
  /** Optional muted line under the figure. */
  meta?: ReactNode
  /** Test id of the figure. */
  figureTestId?: string
}

/**
 * A money stat tile (DESIGN.md, "Money"): overline label with the Currency
 * badge, the figure as the hero and an optional meta line. ARS and USD get a
 * tile each, side by side; they are never added up.
 */
export function StatTile({ label, currency, amount, meta, figureTestId }: StatTileProps) {
  return (
    <Card className="min-w-0 gap-2 px-5 py-4 sm:gap-3 sm:py-5">
      <div className="flex items-center justify-between gap-2">
        <span className="truncate text-xs font-medium tracking-wider text-muted-foreground uppercase">{label}</span>
        <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground">
          {currency}
        </span>
      </div>
      <span
        data-testid={figureTestId}
        className="truncate text-2xl font-semibold tracking-tight text-foreground tabular-nums sm:text-3xl"
      >
        {formatAmount(amount, currency)}
      </span>
      {meta && <span className="text-xs text-muted-foreground">{meta}</span>}
    </Card>
  )
}
