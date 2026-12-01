import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { ExpensesManager } from "./expenses-manager"
import type { Expense } from "@/lib/expenses"
import type { StatementImport } from "@/lib/statement-imports"

function jsonResponse(status: number, body: unknown) {
  return { ok: status >= 200 && status < 300, status, json: async () => body } as Response
}

const ACTIVE_IMPORTS = "GET /api/statement-imports?active=true"
const FIRST_PAGE = "GET /api/expenses"
const SECOND_PAGE = "GET /api/expenses?cursor=c1"
const THIRD_PAGE = "GET /api/expenses?cursor=c2"
const summary = (totalCount: number) => ({
  month: "2026-01",
  totalCount,
  currencies: { ARS: { total: "0.00", count: 0 }, USD: { total: "0.00", count: 0 } },
})

type Route = Response | (() => Promise<Response>)

/**
 * Answers `fetch` by "METHOD url", in order, repeating the last answer. An
 * answer can be a function, to hold a request open.
 */
function routeFetch(routes: Record<string, Route[]>) {
  const allRoutes: Record<string, Route[]> = {
    "GET /api/expenses/summary": [jsonResponse(200, summary(60))],
    [ACTIVE_IMPORTS]: [jsonResponse(200, [])],
    ...routes,
  }
  vi.mocked(fetch).mockImplementation(async (input, init) => {
    const key = `${init?.method ?? "GET"} ${String(input)}`
    const queue = allRoutes[key]
    if (!queue) throw new Error(`Unexpected fetch: ${key}`)
    const answer = queue.length > 1 ? queue.shift()! : queue[0]
    return typeof answer === "function" ? answer() : answer
  })
}

function callsTo(url: string) {
  return vi.mocked(fetch).mock.calls.filter(([input]) => String(input) === url)
}

/** An Expense whose category names it ("Gasto 7") and whose date orders it. */
function expense(n: number, occurredAt: string): Expense {
  return {
    id: `e${String(n).padStart(3, "0")}`,
    amount: "100",
    currency: "ARS",
    category: { id: "cat_super", name: `Gasto ${n}`, source: "SYSTEM" },
    detail: null,
    occurredAt: `${occurredAt}T00:00:00.000Z`,
    createdAt: `${occurredAt}T00:00:00.000Z`,
    updatedAt: `${occurredAt}T00:00:00.000Z`,
    recordedBy: { id: "user_1", name: "walter" },
    cardholder: null,
  }
}

/** Expenses `from`..`to` (inclusive), one per day going back from 2026-03-01. */
function range(from: number, to: number): Expense[] {
  return Array.from({ length: to - from + 1 }, (_, index) => {
    const n = from + index
    const date = new Date(Date.UTC(2026, 2, 1) - n * 86_400_000).toISOString().slice(0, 10)
    return expense(n, date)
  })
}

const processingImport: StatementImport = {
  id: "imp_1",
  status: "PROCESSING",
  kind: "PDF",
  imageCount: 0,
  fileName: "resumen.pdf",
  failureReason: null,
  createdAt: "2026-11-28T12:00:00.000Z",
  finishedAt: null,
  statement: null,
  summary: null,
  totalsCheck: null,
  undoneAt: null,
  hasPayment: false,
  created: { cardAccounts: [], cards: [], cardholders: [], upcomingInstallments: [] },
}

const page = (items: Expense[], nextCursor: string | null) => jsonResponse(200, { items, nextCursor })

function shownExpenses(): string[] {
  return within(screen.getByRole("list", { name: "Historial" }))
    .getAllByRole("listitem")
    .map((row) => row.querySelector("span.truncate")?.textContent ?? "")
}

function historyRegion() {
  return screen.getByRole("region", { name: "Historial" })
}

function scrollHistory() {
  act(() => {
    historyRegion().dispatchEvent(new Event("scroll"))
  })
}

// jsdom has no IntersectionObserver: a stub that lets a test bring the
// end of the list into view.
class FakeIntersectionObserver {
  static instances: FakeIntersectionObserver[] = []
  private targets: Element[] = []
  disconnected = false
  constructor(
    private readonly callback: IntersectionObserverCallback,
    readonly options: IntersectionObserverInit = {}
  ) {
    FakeIntersectionObserver.instances.push(this)
  }
  observe(target: Element) {
    this.targets.push(target)
  }
  unobserve() {}
  disconnect() {
    this.disconnected = true
  }
  takeRecords() {
    return []
  }
  /** The User scrolls the history and the end of the list comes into view. */
  static reachEnd() {
    scrollHistory()
    FakeIntersectionObserver.endInView()
  }

  /** The end of the list is in view without any scrolling (a tall screen). */
  static endInView() {
    act(() => {
      for (const observer of FakeIntersectionObserver.instances.filter((o) => !o.disconnected)) {
        observer.callback(
          observer.targets.map((target) => ({ isIntersecting: true, target }) as IntersectionObserverEntry),
          observer as unknown as IntersectionObserver
        )
      }
    })
  }
}

describe("Expense history (Historial)", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", vi.fn())
    vi.stubGlobal("IntersectionObserver", FakeIntersectionObserver)
    FakeIntersectionObserver.instances = []
    window.localStorage.clear()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it("shows the first page, with the Household's total count in the header", async () => {
    routeFetch({ [FIRST_PAGE]: [page(range(0, 24), "c1")] })

    render(<ExpensesManager viewerId="user_1" />)

    expect(await screen.findByText("Gasto 0")).toBeInTheDocument()
    expect(shownExpenses()).toHaveLength(25)
    await waitFor(() => expect(screen.getByText("60 gastos")).toBeInTheDocument())
    expect(callsTo("/api/expenses?cursor=c1")).toHaveLength(0)
  })

  it("loads the next page when the end of the list comes into view, one request at a time", async () => {
    let release!: (response: Response) => void
    routeFetch({
      [FIRST_PAGE]: [page(range(0, 24), "c1")],
      [SECOND_PAGE]: [() => new Promise<Response>((resolve) => (release = resolve))],
    })

    render(<ExpensesManager viewerId="user_1" />)
    await screen.findByText("Gasto 0")

    FakeIntersectionObserver.reachEnd()
    FakeIntersectionObserver.reachEnd()

    expect(await screen.findByRole("status", { name: "Cargando más gastos" })).toBeInTheDocument()
    expect(callsTo("/api/expenses?cursor=c1")).toHaveLength(1)

    await act(async () => release(page(range(25, 49), "c2")))

    expect(await screen.findByText("Gasto 49")).toBeInTheDocument()
    expect(shownExpenses()).toHaveLength(50)
    expect(screen.queryByRole("status", { name: "Cargando más gastos" })).not.toBeInTheDocument()
  })

  it("on a screen tall enough to show the whole first page, waits for the User to scroll before loading more", async () => {
    routeFetch({
      [FIRST_PAGE]: [page(range(0, 24), "c1")],
      [SECOND_PAGE]: [page(range(25, 49), null)],
    })

    render(<ExpensesManager viewerId="user_1" />)
    await screen.findByText("Gasto 0")

    FakeIntersectionObserver.endInView()

    expect(callsTo("/api/expenses?cursor=c1")).toHaveLength(0)
    expect(shownExpenses()).toHaveLength(25)
    expect(screen.getByRole("button", { name: "Ver más gastos" })).toBeInTheDocument()

    scrollHistory()

    expect(await screen.findByText("Gasto 49")).toBeInTheDocument()
    expect(callsTo("/api/expenses?cursor=c1")).toHaveLength(1)
  })

  it("scrolls inside the history, not the page: the end of the list is watched within it", async () => {
    routeFetch({
      [FIRST_PAGE]: [page(range(0, 24), "c1")],
      [SECOND_PAGE]: [page(range(25, 49), null)],
    })

    render(<ExpensesManager viewerId="user_1" />)
    await screen.findByText("Gasto 0")

    const region = historyRegion()
    expect(region).toHaveAttribute("tabindex", "0")
    expect(within(region).getAllByRole("listitem")).toHaveLength(25)
    const watching = FakeIntersectionObserver.instances.filter((o) => !o.disconnected)
    expect(watching.length).toBeGreaterThan(0)
    expect(watching.every((o) => o.options.root === region)).toBe(true)

    // Scrolling the page doesn't count as scrolling the history.
    FakeIntersectionObserver.endInView()
    act(() => {
      window.dispatchEvent(new Event("scroll"))
    })
    expect(callsTo("/api/expenses?cursor=c1")).toHaveLength(0)

    scrollHistory()
    expect(await screen.findByText("Gasto 49")).toBeInTheDocument()
  })

  it("shows skeletons instead of \"Ver más gastos\" while the next page loads", async () => {
    let release!: (response: Response) => void
    routeFetch({
      [FIRST_PAGE]: [page(range(0, 24), "c1")],
      [SECOND_PAGE]: [() => new Promise<Response>((resolve) => (release = resolve))],
    })

    render(<ExpensesManager viewerId="user_1" />)
    await screen.findByText("Gasto 0")
    expect(screen.queryByRole("status", { name: "Cargando más gastos" })).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole("button", { name: "Ver más gastos" }))

    expect(await screen.findByRole("status", { name: "Cargando más gastos" })).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Ver más gastos" })).not.toBeInTheDocument()

    await act(async () => release(page(range(25, 49), "c2")))

    expect(screen.queryByRole("status", { name: "Cargando más gastos" })).not.toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Ver más gastos" })).toBeInTheDocument()
  })

  it("explains a failed first load without the empty state, and retries", async () => {
    routeFetch({
      [FIRST_PAGE]: [() => Promise.reject(new TypeError("Failed to fetch")), page(range(0, 4), null)],
    })

    render(<ExpensesManager viewerId="user_1" />)

    const alert = await screen.findByRole("alert")
    expect(alert).toHaveTextContent("No pudimos cargar tus gastos. Revisá tu conexión y probá otra vez.")
    expect(screen.queryByText("Todavía no cargaste ningún gasto.")).not.toBeInTheDocument()

    fireEvent.click(within(alert).getByRole("button", { name: "Reintentar" }))

    expect(await screen.findByText("Gasto 4")).toBeInTheDocument()
    expect(screen.queryByRole("alert")).not.toBeInTheDocument()
  })

  it("loads more with the button, then says when nothing is left", async () => {
    routeFetch({
      [FIRST_PAGE]: [page(range(0, 24), "c1")],
      [SECOND_PAGE]: [page(range(25, 49), "c2")],
      [THIRD_PAGE]: [page(range(50, 59), null)],
    })

    render(<ExpensesManager viewerId="user_1" />)
    await screen.findByText("Gasto 0")

    fireEvent.click(screen.getByRole("button", { name: "Ver más gastos" }))
    expect(await screen.findByText("Gasto 49")).toBeInTheDocument()
    expect(screen.queryByText("No hay más gastos")).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole("button", { name: "Ver más gastos" }))
    expect(await screen.findByText("Gasto 59")).toBeInTheDocument()

    expect(screen.getByText("No hay más gastos")).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Ver más gastos" })).not.toBeInTheDocument()
    expect(shownExpenses()).toEqual(range(0, 59).map((e) => e.category.name))
  })

  it("doesn't say there is nothing more when a short history fits in one page", async () => {
    routeFetch({ [FIRST_PAGE]: [page(range(0, 4), null)] })

    render(<ExpensesManager viewerId="user_1" />)
    await screen.findByText("Gasto 4")

    expect(screen.queryByText("No hay más gastos")).not.toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Ver más gastos" })).not.toBeInTheDocument()
  })

  it("says there is nothing more when a single full page is all there is", async () => {
    routeFetch({ [FIRST_PAGE]: [page(range(0, 24), null)] })

    render(<ExpensesManager viewerId="user_1" />)
    await screen.findByText("Gasto 24")

    expect(screen.getByText("No hay más gastos")).toBeInTheDocument()
  })

  it("keeps what is loaded when more can't be loaded, and retries", async () => {
    routeFetch({
      [FIRST_PAGE]: [page(range(0, 24), "c1")],
      [SECOND_PAGE]: [jsonResponse(500, {}), page(range(25, 49), null)],
    })

    render(<ExpensesManager viewerId="user_1" />)
    await screen.findByText("Gasto 0")

    FakeIntersectionObserver.reachEnd()

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "No pudimos cargar más gastos. Algo falló de nuestro lado. Probá otra vez."
    )
    expect(shownExpenses()).toHaveLength(25)

    // The sentinel doesn't keep retrying on its own.
    FakeIntersectionObserver.reachEnd()
    expect(callsTo("/api/expenses?cursor=c1")).toHaveLength(1)

    fireEvent.click(screen.getByRole("button", { name: "Reintentar" }))

    expect(await screen.findByText("Gasto 49")).toBeInTheDocument()
    expect(shownExpenses()).toHaveLength(50)
    expect(screen.queryByText("No pudimos cargar más gastos.")).not.toBeInTheDocument()
  })

  describe("while the history is partly loaded", () => {
    // Loaded: Gasto 0 (2026-03-01) .. Gasto 24 (2026-02-05); more pages exist.
    const loaded = range(0, 24)

    async function createExpense(created: Expense) {
      fireEvent.change(screen.getByLabelText("Monto"), { target: { value: "100" } })
      fireEvent.change(screen.getByLabelText("Tipo de gasto"), { target: { value: "Super" } })
      fireEvent.click(await screen.findByRole("option", { name: /Supermercado/ }))
      fireEvent.change(screen.getByLabelText("Fecha"), { target: { value: created.occurredAt.slice(0, 10) } })
      fireEvent.click(screen.getByRole("button", { name: "Cargar gasto" }))
      await waitFor(() => expect(callsTo("/api/expenses").some(([, init]) => init?.method === "POST")).toBe(true))
    }

    function withCreate(created: Expense, nextCursor: string | null = "c1") {
      routeFetch({
        [FIRST_PAGE]: [page(loaded, nextCursor)],
        "GET /api/expense-categories?q=Super": [
          jsonResponse(200, [{ id: "cat_super", name: "Supermercado", source: "SYSTEM" }]),
        ],
        "POST /api/expenses": [jsonResponse(201, created)],
      })
    }

    it("puts a new Expense dated within what is loaded in its place", async () => {
      withCreate(expense(100, "2026-02-20"))
      render(<ExpensesManager viewerId="user_1" />)
      await screen.findByText("Gasto 0")

      await createExpense(expense(100, "2026-02-20"))

      await waitFor(() => expect(shownExpenses()).toContain("Gasto 100"))
      const shown = shownExpenses()
      // Same date as Gasto 9; ties go by id, newest ("e100") first.
      expect(shown.slice(shown.indexOf("Gasto 8"), shown.indexOf("Gasto 9") + 1)).toEqual([
        "Gasto 8",
        "Gasto 100",
        "Gasto 9",
      ])
    })

    it("leaves a new Expense older than what is loaded for when the User scrolls to it", async () => {
      withCreate(expense(100, "2025-12-01"))
      render(<ExpensesManager viewerId="user_1" />)
      await screen.findByText("Gasto 0")

      await createExpense(expense(100, "2025-12-01"))

      await waitFor(() => expect(callsTo("/api/expenses/summary").length).toBeGreaterThan(1))
      expect(screen.queryByText("Gasto 100")).not.toBeInTheDocument()
    })

    it("shows an older new Expense at the end once the whole history is loaded", async () => {
      withCreate(expense(100, "2025-12-01"), null)
      render(<ExpensesManager viewerId="user_1" />)
      await screen.findByText("Gasto 0")

      await createExpense(expense(100, "2025-12-01"))

      await waitFor(() => expect(shownExpenses().at(-1)).toBe("Gasto 100"))
    })

    async function editDate(name: string, date: string, updated: Expense) {
      routeFetch({
        [FIRST_PAGE]: [page(loaded, "c1")],
        [`PATCH /api/expenses/${updated.id}`]: [jsonResponse(200, updated)],
      })
      render(<ExpensesManager viewerId="user_1" />)
      await screen.findByText("Gasto 0")
      fireEvent.click(screen.getByRole("button", { name: `Editar ${name}` }))
      const form = screen.getByRole("form", { name: "Editar gasto" })
      fireEvent.change(within(form).getByLabelText("Fecha"), { target: { value: date } })
      fireEvent.click(within(form).getByRole("button", { name: "Guardar" }))
    }

    it("moves an edited Expense to its new place", async () => {
      await editDate("Gasto 3", "2026-02-10", { ...loaded[3], occurredAt: "2026-02-10T00:00:00.000Z" })

      await waitFor(() => {
        const shown = shownExpenses()
        expect(shown.indexOf("Gasto 3")).toBe(shown.indexOf("Gasto 19") + 1)
      })
    })

    it("takes an Expense edited to before what is loaded out of view", async () => {
      await editDate("Gasto 3", "2025-06-01", { ...loaded[3], occurredAt: "2025-06-01T00:00:00.000Z" })

      await waitFor(() => expect(screen.queryByText("Gasto 3")).not.toBeInTheDocument())
      expect(shownExpenses()).toHaveLength(24)
    })

    it("shows a new Expense dated before the oldest row on screen but after where the next page starts", async () => {
      // The next page resumes after Gasto 24 (2026-02-05, "e024"). Once it is
      // deleted the oldest row on screen is Gasto 23 (2026-02-06), but an
      // Expense on 2026-02-05 with a newer id still belongs to what is loaded:
      // the next page will never bring it.
      const created = expense(100, "2026-02-05")
      routeFetch({
        [FIRST_PAGE]: [page(loaded, "c1")],
        "DELETE /api/expenses/e024": [jsonResponse(204, null)],
        "GET /api/expense-categories?q=Super": [
          jsonResponse(200, [{ id: "cat_super", name: "Supermercado", source: "SYSTEM" }]),
        ],
        "POST /api/expenses": [jsonResponse(201, created)],
      })
      render(<ExpensesManager viewerId="user_1" />)
      await screen.findByText("Gasto 0")

      fireEvent.click(screen.getByRole("button", { name: "Eliminar Gasto 24" }))
      fireEvent.click(screen.getByRole("button", { name: "Sí, eliminar" }))
      await waitFor(() => expect(screen.queryByText("Gasto 24")).not.toBeInTheDocument())

      await createExpense(created)

      await waitFor(() => expect(shownExpenses().at(-1)).toBe("Gasto 100"))
    })

    it("removes a deleted Expense right away", async () => {
      routeFetch({
        [FIRST_PAGE]: [page(loaded, "c1")],
        "DELETE /api/expenses/e005": [jsonResponse(204, null)],
      })
      render(<ExpensesManager viewerId="user_1" />)
      await screen.findByText("Gasto 0")

      fireEvent.click(screen.getByRole("button", { name: "Eliminar Gasto 5" }))
      fireEvent.click(screen.getByRole("button", { name: "Sí, eliminar" }))

      await waitFor(() => expect(screen.queryByText("Gasto 5")).not.toBeInTheDocument())
      expect(shownExpenses()).toHaveLength(24)
    })
  })

  it("doesn't load more from the old cursor while the history reloads", async () => {
    const imported = expense(200, "2026-03-05")
    let releaseReload!: (response: Response) => void
    let pollRelease!: () => void
    const polled = new Promise<void>((resolve) => (pollRelease = resolve))
    routeFetch({
      [FIRST_PAGE]: [
        page(range(0, 24), "c1"),
        () => new Promise<Response>((resolve) => (releaseReload = resolve)),
      ],
      [SECOND_PAGE]: [page(range(25, 49), "c2")],
      "GET /api/expenses?cursor=c9": [page(range(24, 30), null)],
      [ACTIVE_IMPORTS]: [
        jsonResponse(200, [processingImport]),
        async () => {
          await polled
          return jsonResponse(200, [{ ...processingImport, status: "COMPLETED", finishedAt: "2026-11-28T12:01:00.000Z" }])
        },
      ],
    })

    render(<ExpensesManager viewerId="user_1" importPollIntervalMs={20} />)
    await screen.findByText("Gasto 0")

    pollRelease()
    await waitFor(() => expect(callsTo("/api/expenses")).toHaveLength(2))

    // The User reaches the end while the reload is on its way.
    FakeIntersectionObserver.reachEnd()
    fireEvent.click(screen.getByRole("button", { name: "Ver más gastos" }))
    expect(callsTo("/api/expenses?cursor=c1")).toHaveLength(0)

    await act(async () => releaseReload(page([imported, ...range(0, 23)], "c9")))
    expect(await screen.findByText("Gasto 200")).toBeInTheDocument()
    expect(shownExpenses()).toHaveLength(25)

    // Once it answered, more pages continue from the new cursor.
    fireEvent.click(screen.getByRole("button", { name: "Ver más gastos" }))
    expect(await screen.findByText("Gasto 30")).toBeInTheDocument()
    expect(callsTo("/api/expenses?cursor=c1")).toHaveLength(0)
  })

  it("reloads from the first page once a Statement import completes", async () => {
    const imported = expense(200, "2026-03-05")
    let pollRelease!: () => void
    const polled = new Promise<void>((resolve) => (pollRelease = resolve))
    routeFetch({
      [FIRST_PAGE]: [page(range(0, 24), "c1"), page([imported, ...range(0, 23)], "c9")],
      [SECOND_PAGE]: [page(range(25, 49), "c2")],
      [ACTIVE_IMPORTS]: [
        jsonResponse(200, [processingImport]),
        async () => {
          await polled
          return jsonResponse(200, [{ ...processingImport, status: "COMPLETED", finishedAt: "2026-11-28T12:01:00.000Z" }])
        },
      ],
    })

    render(<ExpensesManager viewerId="user_1" importPollIntervalMs={20} />)
    await screen.findByText("Gasto 0")
    fireEvent.click(screen.getByRole("button", { name: "Ver más gastos" }))
    expect(await screen.findByText("Gasto 49")).toBeInTheDocument()

    pollRelease()

    expect(await screen.findByText("Gasto 200")).toBeInTheDocument()
    expect(shownExpenses()).toHaveLength(25)
    expect(screen.queryByText("Gasto 49")).not.toBeInTheDocument()
  })
})
