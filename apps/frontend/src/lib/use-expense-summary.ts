"use client"

import { useCallback, useEffect, useState } from "react"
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

  const refresh = useCallback(async () => {
    const result = await loadJson<ExpenseSummary>(() => apiFetch(SUMMARY_URL))
    setState("data" in result ? { status: "loaded", summary: result.data } : { status: "failed", failure: result.failure })
  }, [])

  useEffect(() => {
    // Initial load; setState happens after the fetch resolves.
    // eslint-disable-next-line react-hooks/set-state-in-effect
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
    refresh,
    retry,
  }
}
