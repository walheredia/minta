import { act, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { describe, expect, it, vi, beforeEach } from "vitest"
import { ExpensesManager } from "./expenses-manager"
import type { Expense } from "@/lib/expenses"
import type { StatementImport } from "@/lib/statement-imports"

function jsonResponse(status: number, body: unknown) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as Response
}

/** A whole history in one page: `GET /api/expenses` with nothing after it. */
function onePage(items: unknown[]) {
  return jsonResponse(200, { items, nextCursor: null })
}

const ACTIVE_IMPORTS = "GET /api/statement-imports?active=true"

const SUMMARY = "GET /api/expenses/summary"
const emptySummary = {
  month: "2026-01",
  totalCount: 0,
  currencies: { ARS: { total: "0.00", count: 0 }, USD: { total: "0.00", count: 0 } },
}

/**
 * Answers `fetch` by "METHOD url". Each route serves its responses in order
 * and keeps repeating the last one, so polling and reloads stay answered.
 * The month summary answers with zeros unless a test routes it.
 */
type Route = Response | (() => Promise<Response>)

function routeFetch(routes: Record<string, Route[]>) {
  const allRoutes: Record<string, Route[]> = { [SUMMARY]: [jsonResponse(200, emptySummary)], ...routes }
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

const expenses: Expense[] = [
  {
    id: "1",
    amount: "1000",
    currency: "ARS",
    category: { id: "cat_super", name: "Supermercado", source: "SYSTEM" },
    detail: null,
    occurredAt: "2026-01-20T00:00:00.000Z",
    createdAt: "2026-01-20T00:00:00.000Z",
    updatedAt: "2026-01-20T00:00:00.000Z",
    recordedBy: { id: "user_1", name: "walter" },
    cardholder: null,
  },
]

const importedExpense: Expense = {
  ...expenses[0],
  id: "2",
  category: { id: "cat_calzado", name: "Calzado", source: "SYSTEM" },
  detail: "Zapatería Luis",
  cardholder: { id: "holder_ana", name: "Ana Perez", userId: null },
}

const processing: StatementImport = {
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

const completed: StatementImport = {
  ...processing,
  status: "COMPLETED",
  finishedAt: "2026-11-28T12:01:00.000Z",
  statement: {
    cardAccount: { id: "acc_1", issuer: "Galicia", alias: null, displayName: "Visa Galicia" },
    closingDate: "2026-11-28",
    dueDate: "2026-12-10",
    currencies: ["ARS", "USD"],
  },
  summary: { expenseCount: 1, pendingReviewCount: 0, totals: { ARS: "38000.00", USD: "0.00" }, refunds: [] },
}

function pickFile(file: File) {
  fireEvent.change(screen.getByLabelText("Elegir resumen en PDF o capturas"), { target: { files: [file] } })
}

const statementPdf = () => new File(["%PDF-1.7"], "resumen.pdf", { type: "application/pdf" })

describe("ExpensesManager", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", vi.fn())
    window.localStorage.clear()
  })

  it("loads and renders the expense list on mount", async () => {
    routeFetch({
      "GET /api/expenses": [onePage(expenses)],
      [ACTIVE_IMPORTS]: [jsonResponse(200, [])],
    })

    render(<ExpensesManager viewerId="user_1" />)

    await waitFor(() => {
      expect(screen.getByText("Supermercado")).toBeInTheDocument()
    })
  })

  it("silently refreshes and retries the initial list load when the access token expired", async () => {
    routeFetch({
      "GET /api/expenses": [jsonResponse(401, {}), onePage(expenses)],
      "POST /api/auth/refresh": [jsonResponse(200, {})],
      [ACTIVE_IMPORTS]: [jsonResponse(200, [])],
    })

    render(<ExpensesManager viewerId="user_1" />)

    await waitFor(() => {
      expect(screen.getByText("Supermercado")).toBeInTheDocument()
    })

    expect(callsTo("/api/expenses")).toHaveLength(2)
    expect(callsTo("/api/auth/refresh")).toHaveLength(1)
    expect(screen.queryByText(/no pudimos cargar tus gastos/i)).not.toBeInTheDocument()
  })

  it("shows an error when the list fails to load even after a refresh attempt", async () => {
    routeFetch({
      "GET /api/expenses": [jsonResponse(401, {})],
      "POST /api/auth/refresh": [jsonResponse(401, {})],
      [ACTIVE_IMPORTS]: [jsonResponse(401, {})],
    })

    render(<ExpensesManager viewerId="user_1" />)

    await waitFor(() => {
      expect(screen.getByText(/no pudimos cargar tus gastos/i)).toBeInTheDocument()
    })
  })

  describe("monthly summary", () => {
    const summary = (ars: [string, number], usd: [string, number], totalCount: number) => ({
      month: "2026-01",
      totalCount,
      currencies: { ARS: { total: ars[0], count: ars[1] }, USD: { total: usd[0], count: usd[1] } },
    })
    const created: Expense = { ...expenses[0], id: "new", amount: "500" }

    it("shows each Currency's month total and count, and the Household's total count, from the server", async () => {
      routeFetch({
        "GET /api/expenses": [onePage(expenses)],
        [ACTIVE_IMPORTS]: [jsonResponse(200, [])],
        [SUMMARY]: [jsonResponse(200, summary(["123456.78", 12], ["40.50", 1], 87))],
      })

      render(<ExpensesManager viewerId="user_1" />)

      await waitFor(() => expect(screen.getByTestId("total-ARS")).toHaveTextContent("123.456,78"))
      expect(screen.getByTestId("total-USD")).toHaveTextContent("40,50")
      expect(screen.getByText("12 gastos este mes")).toBeInTheDocument()
      expect(screen.getByText("1 gasto este mes")).toBeInTheDocument()
      // The Household's total, not the one Expense loaded here.
      expect(screen.getByText("87 gastos")).toBeInTheDocument()
    })

    it("offers a retry when the summary fails, while the list still renders", async () => {
      routeFetch({
        "GET /api/expenses": [onePage(expenses)],
        [ACTIVE_IMPORTS]: [jsonResponse(200, [])],
        [SUMMARY]: [jsonResponse(500, {}), jsonResponse(200, summary(["1000", 1], ["0.00", 0], 1))],
      })

      render(<ExpensesManager viewerId="user_1" />)

      expect(await screen.findByText("No pudimos cargar los totales del mes.")).toBeInTheDocument()
      expect(screen.getByText("Supermercado")).toBeInTheDocument()

      fireEvent.click(screen.getByRole("button", { name: "Reintentar" }))

      await waitFor(() => expect(screen.getByTestId("total-ARS")).toHaveTextContent("1.000,00"))
      expect(screen.queryByText("No pudimos cargar los totales del mes.")).not.toBeInTheDocument()
    })

    it("refreshes the totals after an Expense is created", async () => {
      routeFetch({
        "GET /api/expenses": [onePage(expenses)],
        [ACTIVE_IMPORTS]: [jsonResponse(200, [])],
        "GET /api/expense-categories?q=Super": [jsonResponse(200, [expenses[0].category])],
        "POST /api/expenses": [jsonResponse(201, created)],
        [SUMMARY]: [
          jsonResponse(200, summary(["1000", 1], ["0.00", 0], 1)),
          jsonResponse(200, summary(["1500", 2], ["0.00", 0], 2)),
        ],
      })

      render(<ExpensesManager viewerId="user_1" />)
      await waitFor(() => expect(screen.getByTestId("total-ARS")).toHaveTextContent("1.000,00"))

      fireEvent.change(screen.getByLabelText("Monto"), { target: { value: "500" } })
      fireEvent.change(screen.getByLabelText("Tipo de gasto"), { target: { value: "Super" } })
      fireEvent.click(await screen.findByRole("option", { name: /Supermercado/ }))
      fireEvent.click(screen.getByRole("button", { name: "Cargar gasto" }))

      await waitFor(() => expect(screen.getByTestId("total-ARS")).toHaveTextContent("1.500,00"))
      expect(screen.getByText("2 gastos")).toBeInTheDocument()
    })

    it("refreshes the totals after an Expense is edited", async () => {
      routeFetch({
        "GET /api/expenses": [onePage(expenses)],
        [ACTIVE_IMPORTS]: [jsonResponse(200, [])],
        "PATCH /api/expenses/1": [jsonResponse(200, { ...expenses[0], amount: "2000" })],
        [SUMMARY]: [
          jsonResponse(200, summary(["1000", 1], ["0.00", 0], 1)),
          jsonResponse(200, summary(["2000", 1], ["0.00", 0], 1)),
        ],
      })

      render(<ExpensesManager viewerId="user_1" />)
      await waitFor(() => expect(screen.getByTestId("total-ARS")).toHaveTextContent("1.000,00"))

      fireEvent.click(screen.getByRole("button", { name: "Editar Supermercado" }))
      fireEvent.click(screen.getByRole("button", { name: "Guardar" }))

      await waitFor(() => expect(screen.getByTestId("total-ARS")).toHaveTextContent("2.000,00"))
    })

    it("refreshes the totals after an Expense is deleted", async () => {
      routeFetch({
        "GET /api/expenses": [onePage(expenses)],
        [ACTIVE_IMPORTS]: [jsonResponse(200, [])],
        "DELETE /api/expenses/1": [jsonResponse(204, null)],
        [SUMMARY]: [
          jsonResponse(200, summary(["1000", 1], ["0.00", 0], 1)),
          jsonResponse(200, summary(["0.00", 0], ["0.00", 0], 0)),
        ],
      })

      render(<ExpensesManager viewerId="user_1" />)
      await waitFor(() => expect(screen.getByTestId("total-ARS")).toHaveTextContent("1.000,00"))

      fireEvent.click(screen.getByRole("button", { name: "Eliminar Supermercado" }))
      fireEvent.click(screen.getByRole("button", { name: "Sí, eliminar" }))

      await waitFor(() => expect(screen.getByTestId("total-ARS")).toHaveTextContent("0,00"))
      expect(screen.getAllByText("Ningún gasto este mes")).toHaveLength(2)
    })

    it("keeps the latest totals when an earlier refresh answers last", async () => {
      const second: Expense = { ...expenses[0], id: "2", category: { id: "cat_cafe", name: "Café", source: "SYSTEM" } }
      let releaseFirstRefresh!: (response: Response) => void
      routeFetch({
        "GET /api/expenses": [onePage([...expenses, second])],
        [ACTIVE_IMPORTS]: [jsonResponse(200, [])],
        "DELETE /api/expenses/1": [jsonResponse(204, null)],
        "DELETE /api/expenses/2": [jsonResponse(204, null)],
        [SUMMARY]: [
          jsonResponse(200, summary(["2000", 2], ["0.00", 0], 2)),
          () => new Promise<Response>((resolve) => (releaseFirstRefresh = resolve)),
          jsonResponse(200, summary(["0.00", 0], ["0.00", 0], 0)),
        ],
      })

      render(<ExpensesManager viewerId="user_1" />)
      await waitFor(() => expect(screen.getByTestId("total-ARS")).toHaveTextContent("2.000,00"))

      fireEvent.click(screen.getByRole("button", { name: "Eliminar Supermercado" }))
      fireEvent.click(screen.getByRole("button", { name: "Sí, eliminar" }))
      await waitFor(() => expect(callsTo("/api/expenses/summary")).toHaveLength(2))

      fireEvent.click(screen.getByRole("button", { name: "Eliminar Café" }))
      fireEvent.click(screen.getByRole("button", { name: "Sí, eliminar" }))
      await waitFor(() => expect(screen.getByTestId("total-ARS")).toHaveTextContent(/^\D*0,00$/))

      // The refresh after the first delete answers last, with stale figures.
      await act(async () => releaseFirstRefresh(jsonResponse(200, summary(["1000", 1], ["0.00", 0], 1))))

      expect(screen.getByTestId("total-ARS")).toHaveTextContent(/^\D*0,00$/)
    })

    it("names the month the totals are for, as the server says", async () => {
      routeFetch({
        "GET /api/expenses": [onePage(expenses)],
        [ACTIVE_IMPORTS]: [jsonResponse(200, [])],
        [SUMMARY]: [jsonResponse(200, { ...summary(["1000", 1], ["0.00", 0], 1), month: "2025-12" })],
      })

      render(<ExpensesManager viewerId="user_1" />)

      expect(await screen.findByText("diciembre de 2025")).toBeInTheDocument()
    })

    it("refreshes the totals once a Statement has been imported", async () => {
      routeFetch({
        "GET /api/expenses": [onePage(expenses), onePage([importedExpense, ...expenses])],
        [ACTIVE_IMPORTS]: [jsonResponse(200, [processing]), jsonResponse(200, [completed])],
        [SUMMARY]: [
          jsonResponse(200, summary(["1000", 1], ["0.00", 0], 1)),
          jsonResponse(200, summary(["39000", 2], ["0.00", 0], 2)),
        ],
      })

      render(<ExpensesManager viewerId="user_1" importPollIntervalMs={20} />)

      await waitFor(() => expect(screen.getByTestId("total-ARS")).toHaveTextContent("39.000,00"))
    })

    it("refreshes the totals after an import is undone", async () => {
      routeFetch({
        "GET /api/expenses": [onePage([importedExpense, ...expenses]), onePage(expenses)],
        [ACTIVE_IMPORTS]: [jsonResponse(200, [completed])],
        "DELETE /api/statement-imports/imp_1": [jsonResponse(204, null)],
        [SUMMARY]: [
          jsonResponse(200, summary(["39000", 2], ["0.00", 0], 2)),
          jsonResponse(200, summary(["1000", 1], ["0.00", 0], 1)),
        ],
      })

      render(<ExpensesManager viewerId="user_1" />)
      await waitFor(() => expect(screen.getByTestId("total-ARS")).toHaveTextContent("39.000,00"))
      fireEvent.click(await screen.findByRole("button", { name: "Deshacer" }))
      fireEvent.click(await screen.findByRole("button", { name: "Sí, deshacer" }))

      await waitFor(() => expect(screen.getByTestId("total-ARS")).toHaveTextContent("1.000,00"))
    })
  })

  describe("importing a Statement", () => {
    it("tells the User, before the first import, who reads the Statement and that the file isn't kept", async () => {
      routeFetch({
        "GET /api/expenses": [onePage(expenses)],
        [ACTIVE_IMPORTS]: [jsonResponse(200, [])],
      })

      render(<ExpensesManager viewerId="user_1" />)

      expect(
        await screen.findByText("Leemos el resumen con Claude, de Anthropic. No guardamos el archivo.")
      ).toBeInTheDocument()
      expect(screen.getByRole("button", { name: "Importar resumen" })).toBeInTheDocument()
    })

    it("uploads the picked PDF and shows that it is being read", async () => {
      routeFetch({
        "GET /api/expenses": [onePage(expenses)],
        [ACTIVE_IMPORTS]: [jsonResponse(200, []), jsonResponse(200, [processing])],
        "POST /api/statement-imports": [jsonResponse(202, [{ id: "imp_1", status: "PROCESSING" }])],
      })

      render(<ExpensesManager viewerId="user_1" importPollIntervalMs={10_000} />)
      await screen.findByText("Supermercado")

      pickFile(statementPdf())

      expect(await screen.findByText("Leyendo tu resumen…")).toBeInTheDocument()
      const [, init] = callsTo("/api/statement-imports")[0]
      const body = init?.body as FormData
      expect((body.getAll("files")[0] as File).name).toBe("resumen.pdf")
      expect(
        screen.queryByText("Leemos el resumen con Claude, de Anthropic. No guardamos el archivo.")
      ).not.toBeInTheDocument()
    })

    it("reloads the Expenses once the Statement has been imported", async () => {
      routeFetch({
        "GET /api/expenses": [onePage(expenses), onePage([importedExpense, ...expenses])],
        [ACTIVE_IMPORTS]: [jsonResponse(200, [processing]), jsonResponse(200, [completed])],
      })

      render(<ExpensesManager viewerId="user_1" importPollIntervalMs={20} />)

      expect(await screen.findByText("Visa Galicia · cierre 28/11 · 1 gasto")).toBeInTheDocument()
      expect(await screen.findByText("Calzado")).toBeInTheDocument()
    })

    it("reloads the Expenses and tells how many wait for review when an import needs it", async () => {
      const pendingExpense: Expense = {
        ...importedExpense,
        category: { id: "cat_otros", name: "Otros", source: "SYSTEM" },
        statementImportId: "imp_1",
        merchant: { key: "ZAPATERIALUIS", name: "Zapatería Luis" },
        pendingReview: true,
      }
      const readyForReview: StatementImport = {
        ...completed,
        status: "READY_FOR_REVIEW",
        summary: { ...completed.summary!, pendingReviewCount: 1 },
      }
      routeFetch({
        "GET /api/expenses": [onePage(expenses), onePage([pendingExpense, ...expenses])],
        [ACTIVE_IMPORTS]: [jsonResponse(200, [processing]), jsonResponse(200, [readyForReview])],
        "GET /api/expenses/pending-review/count": [
          jsonResponse(200, { count: 0, statementImportId: null }),
          jsonResponse(200, { count: 1, statementImportId: "imp_1" }),
        ],
      })

      render(<ExpensesManager viewerId="user_1" importPollIntervalMs={20} />)

      expect(await screen.findByText("Por revisar")).toBeInTheDocument()
      expect(await screen.findByRole("link", { name: /tenés 1 gasto por revisar/i })).toHaveAttribute(
        "href",
        "/gastos/importaciones/imp_1"
      )
    })

    it("brings the User back to the oldest import with pending Expenses", async () => {
      routeFetch({
        "GET /api/expenses": [onePage(expenses)],
        [ACTIVE_IMPORTS]: [jsonResponse(200, [])],
        "GET /api/expenses/pending-review/count": [jsonResponse(200, { count: 4, statementImportId: "imp_old" })],
      })

      render(<ExpensesManager viewerId="user_1" />)

      expect(await screen.findByRole("link", { name: /tenés 4 gastos por revisar/i })).toHaveAttribute(
        "href",
        "/gastos/importaciones/imp_old"
      )
    })

    it("shows why an upload was refused", async () => {
      routeFetch({
        "GET /api/expenses": [onePage(expenses)],
        [ACTIVE_IMPORTS]: [jsonResponse(200, [])],
        "POST /api/statement-imports": [
          jsonResponse(400, { message: '«resumen.pdf» pesa más de 20 MB.', statusCode: 400 }),
        ],
      })

      render(<ExpensesManager viewerId="user_1" />)
      await screen.findByText("Supermercado")

      pickFile(statementPdf())

      expect(await screen.findByRole("alert")).toHaveTextContent('«resumen.pdf» pesa más de 20 MB.')
    })

    it("refuses a file that is neither a PDF nor an image without uploading it", async () => {
      routeFetch({
        "GET /api/expenses": [onePage(expenses)],
        [ACTIVE_IMPORTS]: [jsonResponse(200, [])],
      })

      render(<ExpensesManager viewerId="user_1" />)
      await screen.findByText("Supermercado")

      pickFile(new File(["hola"], "notas.txt", { type: "text/plain" }))

      expect(await screen.findByRole("alert")).toHaveTextContent('«notas.txt» no es un PDF ni una imagen. Subí el resumen en PDF o capturas.')
      expect(callsTo("/api/statement-imports")).toHaveLength(0)
    })

    it("shows that the same Statement was already imported", async () => {
      routeFetch({
        "GET /api/expenses": [onePage(expenses)],
        [ACTIVE_IMPORTS]: [jsonResponse(200, [])],
        "POST /api/statement-imports": [
          jsonResponse(409, { message: "Este resumen ya lo importaste el 03/12.", statusCode: 409 }),
        ],
      })

      render(<ExpensesManager viewerId="user_1" />)
      await screen.findByText("Supermercado")

      pickFile(statementPdf())

      expect(await screen.findByRole("alert")).toHaveTextContent("Este resumen ya lo importaste el 03/12.")
    })

    it("undoes an import: its card goes away and the Expenses reload", async () => {
      routeFetch({
        "GET /api/expenses": [onePage([importedExpense, ...expenses]), onePage(expenses)],
        [ACTIVE_IMPORTS]: [jsonResponse(200, [completed])],
        "DELETE /api/statement-imports/imp_1": [jsonResponse(204, null)],
      })

      render(<ExpensesManager viewerId="user_1" />)
      fireEvent.click(await screen.findByRole("button", { name: "Deshacer" }))
      fireEvent.click(await screen.findByRole("button", { name: "Sí, deshacer" }))

      await waitFor(() =>
        expect(screen.queryByText("Visa Galicia · cierre 28/11 · 1 gasto")).not.toBeInTheDocument()
      )
      await waitFor(() => expect(screen.queryByText("Calzado")).not.toBeInTheDocument())
      expect(screen.getByText("Supermercado")).toBeInTheDocument()
    })

    it("explains when an import couldn't be undone", async () => {
      routeFetch({
        "GET /api/expenses": [onePage(expenses)],
        [ACTIVE_IMPORTS]: [jsonResponse(200, [completed])],
        "DELETE /api/statement-imports/imp_1": [
          jsonResponse(409, { message: "Esta importación ya se deshizo.", statusCode: 409 }),
        ],
      })

      render(<ExpensesManager viewerId="user_1" />)
      fireEvent.click(await screen.findByRole("button", { name: "Deshacer" }))
      fireEvent.click(await screen.findByRole("button", { name: "Sí, deshacer" }))

      const dialog = await screen.findByRole("alertdialog")
      await waitFor(() => expect(dialog).toHaveTextContent("Esta importación ya se deshizo."))
    })
  })

  describe("monthly import quota", () => {
    const QUOTA = "GET /api/statement-imports/quota"
    const quota = (pdfUsed: number, imagesUsed = 0) => ({
      pdf: { used: pdfUsed, limit: 10 },
      images: { used: imagesUsed, limit: 50 },
      resetsOn: "2026-12-01",
    })

    it("says how many PDF imports are left once 2 or fewer remain", async () => {
      routeFetch({
        "GET /api/expenses": [onePage(expenses)],
        [ACTIVE_IMPORTS]: [jsonResponse(200, [])],
        [QUOTA]: [jsonResponse(200, quota(8))],
      })

      render(<ExpensesManager viewerId="user_1" />)

      expect(await screen.findByText("Te quedan 2 importaciones de PDF este mes")).toBeInTheDocument()
      expect(screen.getByRole("button", { name: "Importar resumen" })).toBeEnabled()
    })

    it("uses the singular for the last one", async () => {
      routeFetch({
        "GET /api/expenses": [onePage(expenses)],
        [ACTIVE_IMPORTS]: [jsonResponse(200, [])],
        [QUOTA]: [jsonResponse(200, quota(9))],
      })

      render(<ExpensesManager viewerId="user_1" />)

      expect(await screen.findByText("Te queda 1 importación de PDF este mes")).toBeInTheDocument()
    })

    it("stays quiet while more than 2 remain", async () => {
      routeFetch({
        "GET /api/expenses": [onePage(expenses)],
        [ACTIVE_IMPORTS]: [jsonResponse(200, [])],
        [QUOTA]: [jsonResponse(200, quota(7))],
      })

      render(<ExpensesManager viewerId="user_1" />)
      await screen.findByText("Supermercado")
      await waitFor(() => expect(callsTo("/api/statement-imports/quota")).toHaveLength(1))

      expect(screen.queryByText(/importaci(ón|ones) de PDF este mes/)).not.toBeInTheDocument()
    })

    it("says how many screenshots are left once 5 or fewer remain", async () => {
      routeFetch({
        "GET /api/expenses": [onePage(expenses)],
        [ACTIVE_IMPORTS]: [jsonResponse(200, [])],
        [QUOTA]: [jsonResponse(200, quota(0, 47))],
      })

      render(<ExpensesManager viewerId="user_1" />)

      expect(await screen.findByText("Te quedan 3 capturas este mes")).toBeInTheDocument()
      expect(screen.getByRole("button", { name: "Importar resumen" })).toBeEnabled()
    })

    it("names both quotas when both run low", async () => {
      routeFetch({
        "GET /api/expenses": [onePage(expenses)],
        [ACTIVE_IMPORTS]: [jsonResponse(200, [])],
        [QUOTA]: [jsonResponse(200, quota(9, 49))],
      })

      render(<ExpensesManager viewerId="user_1" />)

      expect(
        await screen.findByText("Te queda 1 importación de PDF y te queda 1 captura este mes")
      ).toBeInTheDocument()
    })

    it("with PDFs spent but screenshots left, keeps the picker open", async () => {
      routeFetch({
        "GET /api/expenses": [onePage(expenses)],
        [ACTIVE_IMPORTS]: [jsonResponse(200, [])],
        [QUOTA]: [jsonResponse(200, quota(10))],
      })

      render(<ExpensesManager viewerId="user_1" />)

      expect(await screen.findByText("No te quedan importaciones de PDF este mes")).toBeInTheDocument()
      expect(screen.getByRole("button", { name: "Importar resumen" })).toBeEnabled()
    })

    it("with screenshots spent but PDFs left, says so", async () => {
      routeFetch({
        "GET /api/expenses": [onePage(expenses)],
        [ACTIVE_IMPORTS]: [jsonResponse(200, [])],
        [QUOTA]: [jsonResponse(200, quota(3, 50))],
      })

      render(<ExpensesManager viewerId="user_1" />)

      expect(await screen.findByText("No te quedan capturas este mes")).toBeInTheDocument()
      expect(screen.getByRole("button", { name: "Importar resumen" })).toBeEnabled()
    })

    it("at both limits, says when it renews and doesn't offer the picker", async () => {
      routeFetch({
        "GET /api/expenses": [onePage(expenses)],
        [ACTIVE_IMPORTS]: [jsonResponse(200, [])],
        [QUOTA]: [jsonResponse(200, quota(10, 50))],
      })

      render(<ExpensesManager viewerId="user_1" />)

      expect(await screen.findByText("Llegaste al límite de este mes. Se renueva el 1/12.")).toBeInTheDocument()
      expect(screen.getByRole("button", { name: "Importar resumen" })).toBeDisabled()
    })

    it("when an upload hits the limit, says it once, in the quota line", async () => {
      routeFetch({
        "GET /api/expenses": [onePage(expenses)],
        [ACTIVE_IMPORTS]: [jsonResponse(200, [])],
        [QUOTA]: [jsonResponse(200, quota(7)), jsonResponse(200, quota(10, 50))],
        "POST /api/statement-imports": [
          jsonResponse(429, {
            statusCode: 429,
            message: "Llegaste al límite de este mes. Se renueva el 1/12.",
            quota: quota(10, 50),
          }),
        ],
      })

      render(<ExpensesManager viewerId="user_1" />)
      await screen.findByText("Supermercado")
      await waitFor(() => expect(callsTo("/api/statement-imports/quota")).toHaveLength(1))

      pickFile(statementPdf())

      expect(await screen.findByText("Llegaste al límite de este mes. Se renueva el 1/12.")).toBeInTheDocument()
      expect(screen.getByRole("button", { name: "Importar resumen" })).toBeDisabled()
      expect(screen.queryByRole("alert")).not.toBeInTheDocument()
    })

    it("shows why an upload of more PDFs than remain was refused", async () => {
      const message = "Este mes te queda 1 importación de PDF: elegí un solo resumen."
      routeFetch({
        "GET /api/expenses": [onePage(expenses)],
        [ACTIVE_IMPORTS]: [jsonResponse(200, [])],
        [QUOTA]: [jsonResponse(200, quota(9))],
        "POST /api/statement-imports": [jsonResponse(429, { statusCode: 429, message, quota: quota(9) })],
      })

      render(<ExpensesManager viewerId="user_1" />)
      await screen.findByText("Te queda 1 importación de PDF este mes")

      fireEvent.change(screen.getByLabelText("Elegir resumen en PDF o capturas"), {
        target: { files: [statementPdf(), statementPdf()] },
      })

      expect(await screen.findByRole("alert")).toHaveTextContent(message)
    })

    it("shows nothing about the quota when it can't be loaded", async () => {
      routeFetch({
        "GET /api/expenses": [onePage(expenses)],
        [ACTIVE_IMPORTS]: [jsonResponse(200, [])],
        [QUOTA]: [jsonResponse(500, { statusCode: 500 })],
      })

      render(<ExpensesManager viewerId="user_1" />)
      await screen.findByText("Supermercado")
      await waitFor(() => expect(callsTo("/api/statement-imports/quota")).toHaveLength(1))

      expect(screen.queryByText(/de PDF este mes|Llegaste al límite/)).not.toBeInTheDocument()
      expect(screen.getByRole("button", { name: "Importar resumen" })).toBeEnabled()
    })
  })
})
