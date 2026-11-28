import { fireEvent, render, screen, waitFor } from "@testing-library/react"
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

const ACTIVE_IMPORTS = "GET /api/statement-imports?active=true"

/**
 * Answers `fetch` by "METHOD url". Each route serves its responses in order
 * and keeps repeating the last one, so polling and reloads stay answered.
 */
function routeFetch(routes: Record<string, Response[]>) {
  vi.mocked(fetch).mockImplementation(async (input, init) => {
    const key = `${init?.method ?? "GET"} ${String(input)}`
    const queue = routes[key]
    if (!queue) throw new Error(`Unexpected fetch: ${key}`)
    return queue.length > 1 ? queue.shift()! : queue[0]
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
  created: { cardAccounts: [], cards: [], cardholders: [] },
}

const completed: StatementImport = {
  ...processing,
  status: "COMPLETED",
  finishedAt: "2026-11-28T12:01:00.000Z",
  statement: {
    cardAccount: { id: "acc_1", issuer: "Galicia", alias: null, displayName: "Visa Galicia" },
    closingDate: "2026-11-28",
    dueDate: "2026-12-10",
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
      "GET /api/expenses": [jsonResponse(200, expenses)],
      [ACTIVE_IMPORTS]: [jsonResponse(200, [])],
    })

    render(<ExpensesManager viewerId="user_1" />)

    await waitFor(() => {
      expect(screen.getByText("Supermercado")).toBeInTheDocument()
    })
  })

  it("silently refreshes and retries the initial list load when the access token expired", async () => {
    routeFetch({
      "GET /api/expenses": [jsonResponse(401, {}), jsonResponse(200, expenses)],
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

  describe("importing a Statement", () => {
    it("tells the User, before the first import, who reads the Statement and that the file isn't kept", async () => {
      routeFetch({
        "GET /api/expenses": [jsonResponse(200, expenses)],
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
        "GET /api/expenses": [jsonResponse(200, expenses)],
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
        "GET /api/expenses": [jsonResponse(200, expenses), jsonResponse(200, [importedExpense, ...expenses])],
        [ACTIVE_IMPORTS]: [jsonResponse(200, [processing]), jsonResponse(200, [completed])],
      })

      render(<ExpensesManager viewerId="user_1" importPollIntervalMs={20} />)

      expect(await screen.findByText("Visa Galicia · cierre 28/11 · 1 gasto")).toBeInTheDocument()
      expect(await screen.findByText("Calzado")).toBeInTheDocument()
    })

    it("shows why an upload was refused", async () => {
      routeFetch({
        "GET /api/expenses": [jsonResponse(200, expenses)],
        [ACTIVE_IMPORTS]: [jsonResponse(200, [])],
        "POST /api/statement-imports": [
          jsonResponse(400, { message: '"resumen.pdf" pesa más de 10 MB.', statusCode: 400 }),
        ],
      })

      render(<ExpensesManager viewerId="user_1" />)
      await screen.findByText("Supermercado")

      pickFile(statementPdf())

      expect(await screen.findByRole("alert")).toHaveTextContent('"resumen.pdf" pesa más de 10 MB.')
    })

    it("refuses a file that is neither a PDF nor an image without uploading it", async () => {
      routeFetch({
        "GET /api/expenses": [jsonResponse(200, expenses)],
        [ACTIVE_IMPORTS]: [jsonResponse(200, [])],
      })

      render(<ExpensesManager viewerId="user_1" />)
      await screen.findByText("Supermercado")

      pickFile(new File(["hola"], "notas.txt", { type: "text/plain" }))

      expect(await screen.findByRole("alert")).toHaveTextContent('"notas.txt" no es un PDF ni una imagen. Subí el resumen en PDF o capturas.')
      expect(callsTo("/api/statement-imports")).toHaveLength(0)
    })

    it("shows that the same Statement was already imported", async () => {
      routeFetch({
        "GET /api/expenses": [jsonResponse(200, expenses)],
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
        "GET /api/expenses": [jsonResponse(200, [importedExpense, ...expenses]), jsonResponse(200, expenses)],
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
        "GET /api/expenses": [jsonResponse(200, expenses)],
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
})
