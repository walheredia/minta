"use client"

import { useId, useState } from "react"
import { ChevronDown, Info } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, cardSurface } from "@/components/ui/card"
import {
  COMMITMENT_KINDS,
  CURRENCIES,
  KIND_LABELS,
  commitmentDiffers,
  monthLabel,
  subtotalSum,
  type CardAccount,
  type CommitmentKind,
  type CurrencySubtotals,
  type HouseholdCommitment,
} from "@/lib/card-accounts"
import { formatAmount, type Currency } from "@/lib/expenses"
import { cn } from "@/lib/utils"

/** How many months the charts show: the current one and the next two. */
const CHART_MONTHS = 3

const overline = "text-xs font-medium uppercase tracking-wider text-muted-foreground"

/** The tone of each kind of figure (DESIGN.md, "Commitment bars"). */
const KIND_TONES: Record<CommitmentKind, string> = {
  paid: "bg-chart-5",
  due: "bg-primary",
  floor: "border border-dashed border-primary bg-primary/20",
}

const CURRENCY_TITLES: Record<Currency, string> = { ARS: "En pesos", USD: "En dólares" }

interface CommitmentSectionProps {
  commitment: HouseholdCommitment
  cardAccounts: CardAccount[]
}

/**
 * "Compromisos por mes": what the Household has to pay on its cards this
 * month and the next two, one bar chart per Currency (never mixed, ADR
 * 0002), and a per-Card-Account detail that reaches the last known month.
 */
export function CommitmentSection({ commitment, cardAccounts }: CommitmentSectionProps) {
  const headingId = useId()
  const detailId = useId()
  const [showDetail, setShowDetail] = useState(false)

  const chartMonths = commitment.months.slice(0, CHART_MONTHS)
  const currencies = CURRENCIES.filter((currency) => chartMonths.some((month) => subtotalSum(month[currency]) > 0))
  const kindsShown = COMMITMENT_KINDS.filter((kind) =>
    chartMonths.some((month) => currencies.some((currency) => Number(month[currency]?.[kind] ?? 0) > 0))
  )
  const anything = commitment.months.some((month) => CURRENCIES.some((currency) => subtotalSum(month[currency]) > 0))

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-3">
      <h2 id={headingId} className={overline}>
        Compromisos por mes
      </h2>

      {currencies.length === 0 ? (
        <p className="rounded-xl border border-dashed px-4 py-6 text-center text-sm text-muted-foreground">
          No tenés nada comprometido para estos meses.
        </p>
      ) : (
        <>
          <div className={cn("grid grid-cols-1 gap-3 sm:gap-4", currencies.length > 1 && "sm:grid-cols-2")}>
            {currencies.map((currency) => (
              <CommitmentChart
                key={currency}
                currency={currency}
                months={chartMonths.map((month) => ({ month: month.month, subtotals: month[currency] }))}
                currentMonth={commitment.currentMonth}
              />
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
            <ul aria-label="Referencias" className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
              {kindsShown.map((kind) => (
                <li key={kind} className="flex items-center gap-1.5">
                  <span aria-hidden className={cn("size-3 rounded-sm", KIND_TONES[kind])} />
                  {KIND_LABELS[kind]}
                </li>
              ))}
            </ul>
            {kindsShown.includes("floor") && (
              <p className="text-xs text-muted-foreground">
                Lo mínimo es lo que ya está en cuotas. Las compras nuevas se suman.
              </p>
            )}
          </div>
        </>
      )}

      {anything && (
        <div className="flex flex-col gap-3">
          <Button
            type="button"
            variant="ghost"
            size="compact"
            aria-expanded={showDetail}
            aria-controls={detailId}
            onClick={() => setShowDetail((value) => !value)}
            className="-ml-2.5 self-start"
          >
            {showDetail ? "Ocultar detalle" : "Ver detalle"}
            <ChevronDown
              aria-hidden
              className={cn(
                "transition-transform duration-150 motion-reduce:transition-none",
                showDetail && "rotate-180"
              )}
            />
          </Button>
          {showDetail && (
            <div id={detailId}>
              <CommitmentDetail commitment={commitment} cardAccounts={cardAccounts} />
            </div>
          )}
        </div>
      )}
    </section>
  )
}

interface ChartMonth {
  month: string
  subtotals: CurrencySubtotals | null
}

/** One Currency's bars: a column per month, the total above, kinds stacked (paid at the bottom). */
function CommitmentChart({
  currency,
  months,
  currentMonth,
}: {
  currency: Currency
  months: ChartMonth[]
  currentMonth: string
}) {
  const titleId = useId()
  const highest = Math.max(...months.map((month) => subtotalSum(month.subtotals)))

  return (
    <Card className="min-w-0 gap-4 px-4 py-4 sm:px-5 sm:py-5">
      <div className="flex items-center justify-between gap-2">
        <h3 id={titleId} className={overline}>
          {CURRENCY_TITLES[currency]}
        </h3>
        <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground">
          {currency}
        </span>
      </div>
      <ul aria-labelledby={titleId} className="grid grid-cols-3 gap-2 sm:gap-3">
        {months.map(({ month, subtotals }) => {
          const total = subtotalSum(subtotals)
          const isCurrent = month === currentMonth
          const label = monthLabel(month, currentMonth)
          const parts = COMMITMENT_KINDS.flatMap((kind) =>
            subtotals?.[kind] ? [{ kind, amount: Number(subtotals[kind]) }] : []
          )
          const spoken =
            parts.length > 0
              ? parts.map((part) => `${formatAmount(part.amount, currency)} ${KIND_LABELS[part.kind].toLowerCase()}`).join(", ")
              : "nada"
          return (
            <li key={month} aria-label={`${label}: ${spoken}`} className="flex min-w-0 flex-col items-center gap-1.5">
              <span
                aria-hidden
                className={cn(
                  "max-w-full text-center tracking-tight wrap-break-word tabular-nums",
                  isCurrent
                    ? "text-sm/6 font-semibold text-foreground sm:text-base/6"
                    : "text-xs/6 text-muted-foreground sm:text-sm/6"
                )}
              >
                {total > 0 ? formatAmount(total, currency) : "—"}
              </span>
              <div aria-hidden className="flex h-28 w-full max-w-16 flex-col justify-end">
                {total > 0 ? (
                  <div
                    className="flex w-full flex-col-reverse overflow-hidden rounded-md"
                    style={{ height: `${Math.max((total / highest) * 100, 4)}%` }}
                  >
                    {parts.map((part) => (
                      <div
                        key={part.kind}
                        className={cn("w-full", KIND_TONES[part.kind])}
                        style={{ height: `${(part.amount / total) * 100}%` }}
                      />
                    ))}
                  </div>
                ) : (
                  <div className="h-px w-full bg-border" />
                )}
              </div>
              <span
                aria-hidden
                className={cn("text-center text-xs/5", isCurrent ? "font-semibold text-foreground" : "text-muted-foreground")}
              >
                {label}
              </span>
            </li>
          )
        })}
      </ul>
    </Card>
  )
}

/** Card Account × month table, from the current month to the last known one, with a total row. */
function CommitmentDetail({ commitment, cardAccounts }: CommitmentSectionProps) {
  const { months, currentMonth } = commitment
  const mismatches = cardAccounts.flatMap((account) =>
    account.commitments.flatMap((cell) =>
      CURRENCIES.flatMap((currency) => {
        const figure = cell[currency]
        return figure && commitmentDiffers(figure) ? [{ account, month: cell.month, currency, figure }] : []
      })
    )
  )

  return (
    <div className="flex flex-col gap-2">
      <div className={cn(cardSurface, "overflow-x-auto overscroll-x-contain")}>
        <table className="w-full min-w-max text-sm">
          <caption className="sr-only">Compromisos por cuenta de tarjeta y mes</caption>
          <thead>
            <tr className="border-b bg-muted text-left">
              <th scope="col" className="sticky left-0 z-10 bg-muted px-4 py-2.5 font-medium text-muted-foreground">
                Cuenta
              </th>
              {months.map(({ month }) => (
                <th
                  key={month}
                  scope="col"
                  className={cn(
                    "px-4 py-2.5 text-right font-medium whitespace-nowrap",
                    month === currentMonth ? "text-foreground" : "text-muted-foreground"
                  )}
                >
                  {monthLabel(month, currentMonth)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y">
            {cardAccounts.map((account) => (
              <tr key={account.id}>
                <th scope="row" className="sticky left-0 z-10 bg-card px-4 py-3 text-left font-medium">
                  <span className="block max-w-40 truncate" title={account.displayName}>
                    {account.displayName}
                  </span>
                </th>
                {months.map(({ month }) => {
                  const cell = account.commitments.find((commitment) => commitment.month === month)
                  const lines = CURRENCIES.flatMap((currency) =>
                    cell?.[currency] ? [{ currency, amount: cell[currency]!.amount }] : []
                  )
                  return (
                    <td key={month} className="px-4 py-3 text-right align-top tabular-nums">
                      {cell && lines.length > 0 ? (
                        <div className="flex flex-col items-end gap-0.5">
                          {lines.map((line) => (
                            <span key={line.currency} className="whitespace-nowrap">
                              {formatAmount(line.amount, line.currency)}
                            </span>
                          ))}
                          <span className="text-xs text-muted-foreground">{KIND_LABELS[cell.kind].toLowerCase()}</span>
                        </div>
                      ) : cell?.kind === "paid" ? (
                        <span className="text-xs text-muted-foreground">pagado</span>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </td>
                  )
                })}
              </tr>
            ))}
            <tr className="bg-muted font-semibold">
              <th scope="row" className="sticky left-0 z-10 bg-muted px-4 py-3 text-left">
                Total
              </th>
              {months.map((month) => {
                const lines = CURRENCIES.flatMap((currency) => {
                  const total = subtotalSum(month[currency])
                  return total > 0 ? [{ currency, total }] : []
                })
                return (
                  <td key={month.month} className="px-4 py-3 text-right align-top tabular-nums">
                    {lines.length > 0 ? (
                      <div className="flex flex-col items-end gap-0.5">
                        {lines.map((line) => (
                          <span key={line.currency} className="whitespace-nowrap">
                            {formatAmount(line.total, line.currency)}
                          </span>
                        ))}
                      </div>
                    ) : (
                      <span className="font-normal text-muted-foreground">—</span>
                    )}
                  </td>
                )
              })}
            </tr>
          </tbody>
        </table>
      </div>
      {mismatches.map(({ account, month, currency, figure }) => (
        <p key={`${account.id}-${month}-${currency}`} className="flex items-start gap-1.5 text-xs text-muted-foreground">
          <Info aria-hidden className="mt-px size-3.5 shrink-0" />
          <span>
            {`${account.displayName}, ${monthLabel(month, currentMonth)}: el último resumen dice ${formatAmount(figure.declared!, currency)} y las cuotas que tenemos anotadas suman ${formatAmount(figure.fromInstallments!, currency)}.`}
          </span>
        </p>
      ))}
    </div>
  )
}
