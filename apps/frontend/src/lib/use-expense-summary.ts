"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { apiFetch } from "@/lib/api-client"
import { loadJson, type LoadFailure } from "@/components/load-error"
import type { Currency } from "@/lib/expenses"

/**
 * `GET /api/expenses/summary`: the current month's total and count per
 * Currency (never combined, ADR 0002) and the Household's total number of
 * Expenses. `total` is a decimal string.
 */
export interface ExpenseSummary {
  month: string
  totalCount: number
  currencies: Record<Currency, { total: string; count: number }>
}

// Without `month` the server answers for the current month, using the same
// UTC calendar month the totals always used.
const SUMMARY_URL = "/api/expenses/summary"

/**
 * "diciembre de 2025" for `2025-12`. Taken from the server's `month` rather
 * than the device clock, so the label always names the month the totals
 * are for (the server counts UTC calendar months).
 */
function monthLabel(month: string): string {
  const [year, monthNumber] = month.split("-").map(Number)
  return new Date(Date.UTC(year, monthNumber - 1, 1)).toLocaleDateString("es-AR", {
    timeZone: "UTC",
    month: "long",
    year: "numeric",
  })
}

export type ExpenseSummaryState =
  | { status: "loading" }
  | { status: "failed"; failure: LoadFailure }
  | { status: "loaded"; summary: ExpenseSummary }

/**
 * The Gastos summary, loaded on mount. `refresh` fetches it again keeping
 * the figures on screen meanwhile (after a mutation); `retry` goes back to
 * the skeleton first (after a failure).
 */
export function useExpenseSummary() {
  const [state, setState] = useState<ExpenseSummaryState>({ status: "loading" })
  // Only the latest request's answer counts: an earlier one answering last
  // would bring back figures from before the latest change.
  const latestRequest = useRef(0)

  const refresh = useCallback(async () => {
    const request = ++latestRequest.current
    const result = await loadJson<ExpenseSummary>(() => apiFetch(SUMMARY_URL))
    if (request !== latestRequest.current) return
    setState("data" in result ? { status: "loaded", summary: result.data } : { status: "failed", failure: result.failure })
  }, [])

  useEffect(() => {
    // Initial load; setState happens after the fetch resolves.
    void refresh()
  }, [refresh])

  const retry = useCallback(() => {
    setState({ status: "loading" })
    void refresh()
  }, [refresh])

  return {
    state,
    /** The Household's number of Expenses; null until the summary loads. */
    totalCount: state.status === "loaded" ? state.summary.totalCount : null,
    /** The month the totals are for ("diciembre de 2025"); null until the summary loads. */
    monthLabel: state.status === "loaded" ? monthLabel(state.summary.month) : null,
    refresh,
    retry,
  }
}
