"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { apiFetch } from "@/lib/api-client"
import { loadJson, type LoadFailure } from "@/components/load-error"
import type { Expense } from "@/lib/expenses"

/** `GET /api/expenses`: a page of the history and where the next one starts. */
interface ExpensePage {
  items: Expense[]
  nextCursor: string | null
}

const HISTORY_URL = "/api/expenses"

/**
 * The server's page size; a full first page means the end is worth announcing.
 * Mirrors `DEFAULT_PAGE_SIZE` in apps/backend/src/expenses/list-expenses.schema.ts.
 */
export const PAGE_SIZE = 25

/** Where an Expense sits in the history's order. */
type HistoryPosition = Pick<Expense, "occurredAt" | "id">

/**
 * The history's order, as the server sorts it: newest `occurredAt` first,
 * then id, both descending. Negative when `a` goes before `b`.
 */
function compareNewestFirst(a: HistoryPosition, b: HistoryPosition): number {
  const byDate = new Date(b.occurredAt).getTime() - new Date(a.occurredAt).getTime()
  if (byDate !== 0) return byDate
  return a.id < b.id ? 1 : a.id > b.id ? -1 : 0
}

/** The next page starts just after the last Expense the server sent. */
function positionAfter(page: ExpensePage, previous: HistoryPosition | null): HistoryPosition | null {
  const last = page.items.at(-1)
  return last ? { occurredAt: last.occurredAt, id: last.id } : previous
}

/** Where the next page starts: the server's opaque cursor and the position it stands for. */
interface Cursor {
  token: string
  position: HistoryPosition | null
}

/** The end-of-list state and its action, as `ExpenseList` shows them. */
export interface HistoryPagination {
  /** More pages exist after the loaded ones. */
  hasMore: boolean
  /** The next page is on its way. */
  loadingMore: boolean
  /** Why the last attempt at the next page failed, if it did. */
  loadMoreFailure: LoadFailure | null
  /** Nothing is left to load and the history is long enough to say so. */
  reachedEnd: boolean
  /** Asks for the next page. */
  onLoadMore: () => void
}

type MoreStatus = { status: "idle" | "loading" } | { status: "failed"; failure: LoadFailure }

/**
 * The Gastos history, a page at a time. The first page loads on mount;
 * `loadMore` appends the next one; `reload` starts over from the first page,
 * keeping the rows on screen until it answers. One request runs at a time:
 * a reload makes a page still on its way stale, and `loadMore` waits for the
 * reload's cursor. `upsert` and `remove` reflect the User's own changes
 * without refetching: an Expense lands in order when it falls before where
 * the next page starts, and is left for that page otherwise.
 */
export function useExpenseHistory() {
  const [items, setItems] = useState<Expense[]>([])
  // The server's cursor. Deleting or moving rows on screen never moves it,
  // so it alone tells what the next page will bring.
  const [cursor, setCursor] = useState<Cursor | null>(null)
  const [pagesLoaded, setPagesLoaded] = useState(0)
  const [loading, setLoading] = useState(true)
  const [loadFailure, setLoadFailure] = useState<LoadFailure | null>(null)
  const [more, setMore] = useState<MoreStatus>({ status: "idle" })
  // Bumped by every reload, so answers to older requests are ignored.
  const generation = useRef(0)
  // The request on its way, if any; `loadMore` never runs beside another.
  const inFlight = useRef<"reload" | "more" | null>(null)

  /**
   * Fetches one page and hands it on, unless a reload started meanwhile.
   * Clears `inFlight` once the current generation's request settles.
   */
  const fetchPage = useCallback(
    async (url: string, onPage: (page: ExpensePage) => void, onFailure: (failure: LoadFailure) => void) => {
      const current = generation.current
      const result = await loadJson<ExpensePage>(() => apiFetch(url))
      if (current !== generation.current) return
      inFlight.current = null
      if ("data" in result) onPage(result.data)
      else onFailure(result.failure)
    },
    []
  )

  const reload = useCallback(async () => {
    generation.current += 1
    inFlight.current = "reload"
    await fetchPage(
      HISTORY_URL,
      (page) => {
        setItems(page.items)
        setCursor(page.nextCursor ? { token: page.nextCursor, position: positionAfter(page, null) } : null)
        setPagesLoaded(1)
        setMore({ status: "idle" })
        setLoadFailure(null)
        setLoading(false)
      },
      (failure) => {
        setLoadFailure(failure)
        setLoading(false)
      }
    )
  }, [fetchPage])

  useEffect(() => {
    // Initial load; setState happens after the fetch resolves.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void reload()
  }, [reload])

  /** After a failed first load: back to the skeleton, then reload. */
  const retry = useCallback(() => {
    setLoading(true)
    setLoadFailure(null)
    void reload()
  }, [reload])

  const loadMore = useCallback(async () => {
    if (!cursor || inFlight.current) return
    inFlight.current = "more"
    setMore({ status: "loading" })
    await fetchPage(
      `${HISTORY_URL}?cursor=${encodeURIComponent(cursor.token)}`,
      (page) => {
        setItems((previous) => {
          const known = new Set(previous.map((expense) => expense.id))
          return [...previous, ...page.items.filter((expense) => !known.has(expense.id))]
        })
        setCursor(page.nextCursor ? { token: page.nextCursor, position: positionAfter(page, cursor.position) } : null)
        setPagesLoaded((pages) => pages + 1)
        setMore({ status: "idle" })
      },
      (failure) => setMore({ status: "failed", failure })
    )
  }, [cursor, fetchPage])

  const upsert = useCallback(
    (expense: Expense) => {
      setItems((previous) => {
        const others = previous.filter((item) => item.id !== expense.id)
        // After where the next page starts: it shows up when the User
        // scrolls to its page, never out of order and never twice.
        if (cursor?.position && compareNewestFirst(expense, cursor.position) > 0) return others
        return [...others, expense].sort(compareNewestFirst)
      })
    },
    [cursor]
  )

  const remove = useCallback((id: string) => {
    setItems((previous) => previous.filter((item) => item.id !== id))
  }, [])

  const pagination: HistoryPagination = {
    hasMore: cursor !== null,
    loadingMore: more.status === "loading",
    loadMoreFailure: more.status === "failed" ? more.failure : null,
    // "No hay más gastos" is worth saying once the User went past one page, or the one page was full.
    reachedEnd: cursor === null && (pagesLoaded > 1 || items.length >= PAGE_SIZE),
    onLoadMore: () => void loadMore(),
  }

  return {
    items,
    loading,
    loadFailure,
    pagination,
    loadMore,
    reload,
    retry,
    upsert,
    remove,
  }
}
