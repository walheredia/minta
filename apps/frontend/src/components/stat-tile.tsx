import type { ReactNode } from "react"
import { Card } from "@/components/ui/card"
import { formatAmount, type Currency } from "@/lib/expenses"
import { cn } from "@/lib/utils"

/** Characters ("$ 1.234.567,89" is 14) past which a figure no longer fits a phone-width tile at `text-lg`. */
const LONG_FIGURE = 14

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
  const figure = formatAmount(amount, currency)
  return (
    <Card className="min-w-0 gap-2 px-4 py-4 sm:gap-3 sm:px-5 sm:py-5">
      <div className="flex items-center justify-between gap-2">
        <span className="truncate text-xs font-medium tracking-wider text-muted-foreground uppercase">{label}</span>
        <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground">
          {currency}
        </span>
      </div>
      {/* Two tiles sit side by side even on a phone, so below sm the figure
          is smaller, and a figure as long as a 9-digit ARS amount smaller
          still. It wraps rather than hides digits if one ever doesn't fit. */}
      <span
        data-testid={figureTestId}
        className={cn(
          "font-semibold tracking-tight wrap-break-word text-foreground tabular-nums sm:text-3xl",
          figure.length > LONG_FIGURE ? "text-base" : "text-lg"
        )}
      >
        {figure}
      </span>
      {meta && <span className="text-xs text-muted-foreground">{meta}</span>}
    </Card>
  )
}
