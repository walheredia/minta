"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { apiFetch } from "@/lib/api-client"
import type { Expense } from "@/lib/expenses"

/** `GET /api/expenses`: a page of the history and where the next one starts. */
interface ExpensePage {
  items: Expense[]
  nextCursor: string | null
}

const HISTORY_URL = "/api/expenses"

/** The server's page size; a full first page means the end is worth announcing. */
export const PAGE_SIZE = 25

/**
 * The history's order, as the server sorts it: newest `occurredAt` first,
 * then id, both descending. Negative when `a` goes before `b`.
 */
function compareNewestFirst(a: Expense, b: Expense): number {
  const byDate = new Date(b.occurredAt).getTime() - new Date(a.occurredAt).getTime()
  if (byDate !== 0) return byDate
  return a.id < b.id ? 1 : a.id > b.id ? -1 : 0
}

type MoreStatus = "idle" | "loading" | "failed"

/**
 * The Gastos history, a page at a time. The first page loads on mount;
 * `loadMore` appends the next one (one request at a time); `reload` starts
 * over from the first page, keeping the rows on screen until it answers.
 * `upsert` and `remove` reflect the User's own changes without refetching:
 * an Expense lands in order when it falls within what is loaded, and is left
 * for a later page otherwise.
 */
export function useExpenseHistory() {
  const [items, setItems] = useState<Expense[]>([])
  const [nextCursor, setNextCursor] = useState<string | null>(null)
  const [pagesLoaded, setPagesLoaded] = useState(0)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [moreStatus, setMoreStatus] = useState<MoreStatus>("idle")
  // A reload makes any page still on its way stale.
  const generation = useRef(0)
  const moreInFlight = useRef(false)

  const reload = useCallback(async () => {
    const current = ++generation.current
    moreInFlight.current = false
    try {
      const response = await apiFetch(HISTORY_URL)
      if (current !== generation.current) return
      if (!response.ok) {
        setLoadError("No pudimos cargar tus gastos. Probá otra vez.")
        return
      }
      const data = (await response.json()) as ExpensePage
      if (current !== generation.current) return
      setItems(data.items)
      setNextCursor(data.nextCursor)
      setPagesLoaded(1)
      setMoreStatus("idle")
      setLoadError(null)
    } catch {
      if (current === generation.current) {
        setLoadError("Sin conexión con el servidor. Revisá tu internet y probá otra vez.")
      }
    } finally {
      if (current === generation.current) setLoading(false)
    }
  }, [])

  useEffect(() => {
    // Initial load; setState happens after the fetch resolves.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void reload()
  }, [reload])

  const loadMore = useCallback(async () => {
    if (!nextCursor || moreInFlight.current) return
    moreInFlight.current = true
    const current = generation.current
    setMoreStatus("loading")
    try {
      const response = await apiFetch(`${HISTORY_URL}?cursor=${encodeURIComponent(nextCursor)}`)
      if (current !== generation.current) return
      if (!response.ok) {
        setMoreStatus("failed")
        return
      }
      const data = (await response.json()) as ExpensePage
      if (current !== generation.current) return
      setItems((previous) => {
        const known = new Set(previous.map((expense) => expense.id))
        return [...previous, ...data.items.filter((expense) => !known.has(expense.id))]
      })
      setNextCursor(data.nextCursor)
      setPagesLoaded((pages) => pages + 1)
      setMoreStatus("idle")
    } catch {
      if (current === generation.current) setMoreStatus("failed")
    } finally {
      if (current === generation.current) moreInFlight.current = false
    }
  }, [nextCursor])

  const upsert = useCallback(
    (expense: Expense) => {
      setItems((previous) => {
        const others = previous.filter((item) => item.id !== expense.id)
        const oldest = others.at(-1)
        // Older than every loaded row while more pages exist: it shows up
        // when the User scrolls to its page, never out of order.
        if (nextCursor && oldest && compareNewestFirst(expense, oldest) > 0) return others
        return [...others, expense].sort(compareNewestFirst)
      })
    },
    [nextCursor]
  )

  const remove = useCallback((id: string) => {
    setItems((previous) => previous.filter((item) => item.id !== id))
  }, [])

  return {
    items,
    loading,
    loadError,
    hasMore: nextCursor !== null,
    loadingMore: moreStatus === "loading",
    loadMoreFailed: moreStatus === "failed",
    /** "No hay más gastos" is worth saying once the User went past one page, or the one page was full. */
    reachedEnd: nextCursor === null && (pagesLoaded > 1 || items.length >= PAGE_SIZE),
    loadMore,
    reload,
    upsert,
    remove,
  }
}
