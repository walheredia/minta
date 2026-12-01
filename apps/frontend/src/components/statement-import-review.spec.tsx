import { fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { StatementImportReview } from "./statement-import-review"
import type { ExpenseCategory } from "@/lib/expenses"
import type { PossibleDuplicate, ReviewGroup, StatementImport, UpcomingInstallment } from "@/lib/statement-imports"

const push = vi.fn()

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push }),
}))

function jsonResponse(status: number, body: unknown) {
  return { ok: status >= 200 && status < 300, status, json: async () => body } as Response
}

const otros: ExpenseCategory = { id: "cat_otros", name: "Otros", source: "SYSTEM" }
const electronica: ExpenseCategory = { id: "cat_elec", name: "Electrónica", source: "SYSTEM" }
const libros: ExpenseCategory = { id: "cat_libros", name: "Libros", source: "SYSTEM" }

const mercadoLibre: ReviewGroup = {
  merchantKey: "MERCADOLIBRE",
  merchantName: "MercadoLibre",
  total: { ARS: "45000.00", USD: "0.00" },
  category: otros,
  expenses: [
    { id: "exp_1", amount: "25000.00", currency: "ARS", occurredAt: "2026-11-02T00:00:00.000Z", detail: "MercadoLibre", category: otros },
    { id: "exp_2", amount: "12000.00", currency: "ARS", occurredAt: "2026-11-09T00:00:00.000Z", detail: "MercadoLibre", category: otros },
    { id: "exp_3", amount: "8000.00", currency: "ARS", occurredAt: "2026-11-16T00:00:00.000Z", detail: "MercadoLibre", category: otros },
  ],
}

const kiosco: ReviewGroup = {
  merchantKey: "KIOSCO EL PATO",
  merchantName: "Kiosco El Pato",
  total: { ARS: "3500.00", USD: "0.00" },
  category: otros,
  expenses: [
    { id: "exp_4", amount: "3500.00", currency: "ARS", occurredAt: "2026-11-04T00:00:00.000Z", detail: "Kiosco El Pato", category: otros },
  ],
}

const supermercado: ExpenseCategory = { id: "cat_super", name: "Supermercado", source: "SYSTEM" }
const combustible: ExpenseCategory = { id: "cat_nafta", name: "Combustible", source: "SYSTEM" }

const cotoDuplicate: PossibleDuplicate = {
  imported: { id: "exp_coto", amount: "40000", currency: "ARS", occurredAt: "2026-11-06T00:00:00.000Z", detail: "Coto", category: supermercado },
  manual: {
    id: "exp_super",
    amount: "40000",
    currency: "ARS",
    occurredAt: "2026-11-08T00:00:00.000Z",
    detail: "Súper del sábado",
    category: otros,
    recordedBy: { id: "usr_ana", name: "Ana" },
  },
}

const naftaDuplicate: PossibleDuplicate = {
  imported: { id: "exp_ypf", amount: "30000", currency: "ARS", occurredAt: "2026-11-12T00:00:00.000Z", detail: "YPF", category: combustible },
  manual: {
    id: "exp_nafta",
    amount: "30000",
    currency: "ARS",
    occurredAt: "2026-11-15T00:00:00.000Z",
    detail: "Nafta",
    category: combustible,
    recordedBy: { id: "usr_ana", name: "Ana" },
  },
}

function anImport(
  groups: ReviewGroup[],
  overrides: Partial<StatementImport> = {},
  duplicates: PossibleDuplicate[] = []
): StatementImport {
  return {
    id: "imp_1",
    status: groups.length > 0 || duplicates.length > 0 ? "READY_FOR_REVIEW" : "COMPLETED",
    kind: "PDF",
    imageCount: 0,
    fileName: "resumen-macro.pdf",
    failureReason: null,
    createdAt: "2026-11-28T12:00:00.000Z",
    finishedAt: "2026-11-28T12:01:00.000Z",
    statement: {
      cardAccount: { id: "acc_1", issuer: "Macro", alias: null, displayName: "Visa Macro" },
      closingDate: "2026-11-25",
      dueDate: "2026-12-07",
      currencies: ["ARS", "USD"],
    },
    summary: {
      expenseCount: 5,
      pendingReviewCount: groups.reduce((count, group) => count + group.expenses.length, 0),
      totals: { ARS: "88500.00", USD: "1.99" },
      refunds: [],
    },
    created: { cardAccounts: [], cards: [], cardholders: [], upcomingInstallments: [] },
    totalsCheck: null,
    undoneAt: null,
    hasPayment: false,
    review: { groups, duplicates },
    ...overrides,
  }
}

type Route = (init: RequestInit | undefined) => Response | Promise<Response>

/** Answers each request by URL prefix; category searches answer `searchResults`. */
function serve(routes: Record<string, Route>, searchResults: ExpenseCategory[] = [electronica, libros]) {
  vi.mocked(fetch).mockImplementation(async (input, init) => {
    const url = String(input)
    if (url.startsWith("/api/expense-categories")) return jsonResponse(200, searchResults)
    const route = Object.keys(routes).find((prefix) => url.startsWith(prefix))
    if (!route) throw new Error(`Unexpected request ${init?.method ?? "GET"} ${url}`)
    return routes[route](init)
  })
}

function reviewPosts() {
  return vi.mocked(fetch).mock.calls.filter(([url]) => url === "/api/statement-imports/imp_1/review")
}

function postedBody() {
  return JSON.parse(String(reviewPosts()[0][1]!.body))
}

async function groupNamed(name: string) {
  return screen.findByRole("group", { name })
}

async function pick(field: HTMLElement, text: string, option: RegExp) {
  fireEvent.change(field, { target: { value: text } })
  fireEvent.click(await screen.findByRole("option", { name: option }))
}

describe("StatementImportReview", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", vi.fn())
    push.mockClear()
  })

  it("shows the Statement with its totals and one group per Merchant, prefilled with the best guess", async () => {
    serve({ "/api/statement-imports/imp_1": () => jsonResponse(200, anImport([mercadoLibre, kiosco])) })

    render(<StatementImportReview statementImportId="imp_1" viewerId="usr_lucia" />)

    expect(await screen.findByRole("heading", { name: "Visa Macro" })).toBeInTheDocument()
    expect(screen.getByText(/cierre 25\/11/i)).toBeInTheDocument()
    expect(screen.getByTestId("import-total-ARS")).toHaveTextContent(/88\.500,00/)
    const group = await groupNamed("MercadoLibre")
    expect(within(group).getByText("3 movimientos")).toBeInTheDocument()
    expect(within(group).getByText(/45\.000,00/)).toBeInTheDocument()
    expect(within(group).getByLabelText("Tipo de gasto")).toHaveValue("Otros")
    expect(within(group).getByRole("checkbox", { name: "Recordar para este comercio" })).toBeChecked()
  })

  it("saves the category chosen for each group and remembers it by default", async () => {
    serve({
      "/api/statement-imports/imp_1/review": () => jsonResponse(200, anImport([])),
      "/api/statement-imports/imp_1": () => jsonResponse(200, anImport([mercadoLibre, kiosco])),
    })
    render(<StatementImportReview statementImportId="imp_1" viewerId="usr_lucia" />)
    const group = await groupNamed("MercadoLibre")

    await pick(within(group).getByLabelText("Tipo de gasto"), "elec", /electrónica/i)
    fireEvent.click(screen.getByRole("button", { name: "Guardar revisión" }))

    expect(await screen.findByText("Todo clasificado")).toBeInTheDocument()
    expect(postedBody()).toEqual({
      groups: [
        { merchantKey: "MERCADOLIBRE", category: { source: "SYSTEM", id: "cat_elec" }, remember: true, overrides: [] },
        { merchantKey: "KIOSCO EL PATO", category: { source: "SYSTEM", id: "cat_otros" }, remember: true, overrides: [] },
      ],
      duplicates: [],
    })
  })

  it("doesn't remember a Merchant whose box was unticked", async () => {
    serve({
      "/api/statement-imports/imp_1/review": () => jsonResponse(200, anImport([])),
      "/api/statement-imports/imp_1": () => jsonResponse(200, anImport([mercadoLibre])),
    })
    render(<StatementImportReview statementImportId="imp_1" viewerId="usr_lucia" />)
    const group = await groupNamed("MercadoLibre")

    fireEvent.click(within(group).getByRole("checkbox", { name: "Recordar para este comercio" }))
    fireEvent.click(screen.getByRole("button", { name: "Guardar revisión" }))

    await waitFor(() => expect(reviewPosts()).toHaveLength(1))
    expect(postedBody().groups[0].remember).toBe(false)
  })

  it("overrides the category of one line of a group", async () => {
    serve({
      "/api/statement-imports/imp_1/review": () => jsonResponse(200, anImport([])),
      "/api/statement-imports/imp_1": () => jsonResponse(200, anImport([mercadoLibre])),
    })
    render(<StatementImportReview statementImportId="imp_1" viewerId="usr_lucia" />)
    const group = await groupNamed("MercadoLibre")

    await pick(within(group).getByLabelText("Tipo de gasto"), "elec", /electrónica/i)
    fireEvent.click(within(group).getByRole("button", { name: "Ver los 3 movimientos" }))
    const lines = within(group).getAllByRole("listitem")
    await pick(within(lines[1]).getByRole("combobox"), "libr", /libros/i)
    fireEvent.click(screen.getByRole("button", { name: "Guardar revisión" }))

    await waitFor(() => expect(reviewPosts()).toHaveLength(1))
    expect(postedBody().groups[0]).toEqual({
      merchantKey: "MERCADOLIBRE",
      category: { source: "SYSTEM", id: "cat_elec" },
      remember: true,
      overrides: [{ expenseId: "exp_2", category: { source: "SYSTEM", id: "cat_libros" } }],
    })
  })

  it("lists the Upcoming Installments the import created, one line per purchase", async () => {
    const upcoming = (number: number, overrides: Partial<UpcomingInstallment> = {}): UpcomingInstallment => ({
      id: `up_${number}`,
      cardAccountId: "acc_1",
      merchantName: "Sport 78",
      purchaseDate: "2026-10-13",
      number,
      count: 6,
      amount: "10000",
      currency: "ARS",
      expectedBillingMonth: "2026-11",
      status: "PENDING",
      ...overrides,
    })
    const created = {
      cardAccounts: [],
      cards: [],
      cardholders: [],
      upcomingInstallments: [
        ...[2, 3, 4, 5, 6].map((number) => upcoming(number)),
        upcoming(2, { id: "up_skill", merchantName: "Skillshare", count: 3, amount: "12", currency: "USD" }),
      ],
    }
    serve({ "/api/statement-imports/imp_1": () => jsonResponse(200, anImport([], { created })) })

    render(<StatementImportReview statementImportId="imp_1" viewerId="usr_lucia" />)

    const news = await screen.findByRole("region", { name: "Nuevo en esta importación" })
    expect(within(news).getByText(/Sport 78 · 5 cuotas de \$\s?10\.000,00/)).toBeInTheDocument()
    expect(within(news).getByText(/Skillshare · 1 cuota de US\$\s?12,00/)).toBeInTheDocument()
    expect(within(news).getAllByText("Cuotas pendientes")).toHaveLength(2)
  })

  it("says everything is classified when nothing is pending", async () => {
    serve({ "/api/statement-imports/imp_1": () => jsonResponse(200, anImport([])) })

    render(<StatementImportReview statementImportId="imp_1" viewerId="usr_lucia" />)

    expect(await screen.findByText("Todo clasificado")).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "Volver a Gastos" })).toHaveAttribute("href", "/gastos")
    expect(screen.queryByRole("button", { name: "Guardar revisión" })).not.toBeInTheDocument()
  })

  it("offers to leave the review for later", async () => {
    serve({ "/api/statement-imports/imp_1": () => jsonResponse(200, anImport([kiosco])) })

    render(<StatementImportReview statementImportId="imp_1" viewerId="usr_lucia" />)

    expect(await screen.findByRole("link", { name: "Dejar para después" })).toHaveAttribute("href", "/gastos")
  })

  it("explains a failed load and retries", async () => {
    let attempts = 0
    serve({
      "/api/statement-imports/imp_1": () =>
        ++attempts === 1 ? jsonResponse(500, {}) : jsonResponse(200, anImport([kiosco])),
    })
    render(<StatementImportReview statementImportId="imp_1" viewerId="usr_lucia" />)

    const alert = await screen.findByRole("alert")
    expect(alert).toHaveTextContent("No pudimos cargar la importación.")
    expect(alert).toHaveTextContent("Algo falló de nuestro lado. Probá otra vez.")
    fireEvent.click(screen.getByRole("button", { name: "Reintentar" }))

    expect(await groupNamed("Kiosco El Pato")).toBeInTheDocument()
  })

  it("asks to check the connection when the server can't be reached", async () => {
    vi.mocked(fetch).mockRejectedValue(new TypeError("Failed to fetch"))

    render(<StatementImportReview statementImportId="imp_1" viewerId="usr_lucia" />)

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "No pudimos cargar la importación. Revisá tu conexión y probá otra vez."
    )
  })

  it("leaves out the dollar tile when the Statement has no dollar figures", async () => {
    const pesosOnly = anImport([kiosco])
    serve({
      "/api/statement-imports/imp_1": () =>
        jsonResponse(200, {
          ...pesosOnly,
          statement: { ...pesosOnly.statement!, currencies: ["ARS"] },
          summary: { ...pesosOnly.summary!, totals: { ARS: "3500.00", USD: "0.00" } },
        }),
    })

    render(<StatementImportReview statementImportId="imp_1" viewerId="usr_lucia" />)

    expect(await screen.findByTestId("import-total-ARS")).toHaveTextContent(/3\.500,00/)
    expect(screen.queryByTestId("import-total-USD")).not.toBeInTheDocument()
  })

  describe("a failed import", () => {
    const failed = anImport([], {
      status: "FAILED",
      failureReason: "Este archivo no parece un resumen de tarjeta. Subí el PDF del resumen que te manda el banco.",
      statement: null,
      summary: null,
      review: { groups: [], duplicates: [] },
    })

    it("says what happened and offers to upload the file again", async () => {
      serve({
        "/api/statement-imports/imp_1": () => jsonResponse(200, failed),
        "/api/statement-imports": () => jsonResponse(202, [{ id: "imp_2", status: "PROCESSING" }]),
      })

      render(<StatementImportReview statementImportId="imp_1" viewerId="usr_lucia" />)

      const alert = await screen.findByRole("alert")
      expect(within(alert).getByText("No pudimos importar el resumen")).toBeInTheDocument()
      expect(within(alert).getByText(/no parece un resumen de tarjeta/)).toBeInTheDocument()
      expect(within(alert).getByRole("button", { name: "Reintentar" })).toBeInTheDocument()

      const picker = screen.getByLabelText("Elegir resumen en PDF o capturas")
      fireEvent.change(picker, { target: { files: [new File(["%PDF-1.7"], "resumen.pdf", { type: "application/pdf" })] } })

      await waitFor(() => expect(push).toHaveBeenCalledWith("/gastos"))
    })
  })

  it("says the viewer entered a duplicate by hand as \"vos\"", async () => {
    const mine = { ...cotoDuplicate, manual: { ...cotoDuplicate.manual, recordedBy: { id: "usr_lucia", name: "lucia" } } }
    serve({ "/api/statement-imports/imp_1": () => jsonResponse(200, anImport([], {}, [mine])) })

    render(<StatementImportReview statementImportId="imp_1" viewerId="usr_lucia" />)

    expect(await screen.findByRole("group", { name: "Cargado a mano por vos" })).toBeInTheDocument()
  })

  it("keeps the decisions on screen when saving fails", async () => {
    serve({
      "/api/statement-imports/imp_1/review": () => jsonResponse(500, {}),
      "/api/statement-imports/imp_1": () => jsonResponse(200, anImport([kiosco])),
    })
    render(<StatementImportReview statementImportId="imp_1" viewerId="usr_lucia" />)
    await groupNamed("Kiosco El Pato")

    fireEvent.click(screen.getByRole("button", { name: "Guardar revisión" }))

    expect(await screen.findByRole("alert")).toHaveTextContent("No pudimos guardar la revisión. Probá otra vez.")
    expect(await groupNamed("Kiosco El Pato")).toBeInTheDocument()
  })

  describe("possible duplicates", () => {
    it("shows each imported Expense beside the hand-entered one it may repeat", async () => {
      serve({ "/api/statement-imports/imp_1": () => jsonResponse(200, anImport([], {}, [cotoDuplicate])) })

      render(<StatementImportReview statementImportId="imp_1" viewerId="usr_lucia" />)

      expect(await screen.findByRole("heading", { name: "Posibles duplicados" })).toBeInTheDocument()
      const pair = await groupNamed("Posible duplicado de Coto")
      const imported = within(pair).getByRole("group", { name: "Del resumen" })
      expect(imported).toHaveTextContent("Coto")
      expect(imported).toHaveTextContent(/6 nov/)
      expect(imported).toHaveTextContent("Supermercado")
      expect(imported).toHaveTextContent(/40\.000,00/)
      const manual = within(pair).getByRole("group", { name: "Cargado a mano por Ana" })
      expect(manual).toHaveTextContent("Súper del sábado")
      expect(manual).toHaveTextContent(/8 nov/)
      expect(manual).toHaveTextContent(/40\.000,00/)
      expect(screen.queryByText("Todo clasificado")).not.toBeInTheDocument()
    })

    it("saves which pairs keep the imported Expense and which are different, leaving the rest for later", async () => {
      serve({
        "/api/statement-imports/imp_1/review": () => jsonResponse(200, anImport([], {}, [])),
        "/api/statement-imports/imp_1": () =>
          jsonResponse(200, anImport([], {}, [cotoDuplicate, naftaDuplicate])),
      })
      render(<StatementImportReview statementImportId="imp_1" viewerId="usr_lucia" />)
      const coto = await groupNamed("Posible duplicado de Coto")

      fireEvent.click(within(coto).getByRole("button", { name: "Quedarme con el importado" }))
      fireEvent.click(screen.getByRole("button", { name: "Guardar revisión" }))

      expect(await screen.findByText("Todo clasificado")).toBeInTheDocument()
      expect(postedBody()).toEqual({
        groups: [],
        duplicates: [{ importedExpenseId: "exp_coto", manualExpenseId: "exp_super", keep: "IMPORTED" }],
      })
    })

    it("marks the hand-entered Expense that will be deleted, and lets the User change their mind", async () => {
      serve({
        "/api/statement-imports/imp_1/review": () => jsonResponse(200, anImport([], {}, [])),
        "/api/statement-imports/imp_1": () => jsonResponse(200, anImport([], {}, [cotoDuplicate])),
      })
      render(<StatementImportReview statementImportId="imp_1" viewerId="usr_lucia" />)
      const pair = await groupNamed("Posible duplicado de Coto")
      const keepImported = within(pair).getByRole("button", { name: "Quedarme con el importado" })
      const different = within(pair).getByRole("button", { name: "Son distintos" })

      fireEvent.click(keepImported)
      expect(keepImported).toHaveAttribute("aria-pressed", "true")
      expect(within(pair).getByText("Se va a borrar")).toBeInTheDocument()

      fireEvent.click(different)
      expect(different).toHaveAttribute("aria-pressed", "true")
      expect(keepImported).toHaveAttribute("aria-pressed", "false")
      expect(within(pair).queryByText("Se va a borrar")).not.toBeInTheDocument()
      fireEvent.click(screen.getByRole("button", { name: "Guardar revisión" }))

      await waitFor(() => expect(reviewPosts()).toHaveLength(1))
      expect(postedBody().duplicates).toEqual([
        { importedExpenseId: "exp_coto", manualExpenseId: "exp_super", keep: "BOTH" },
      ])
    })

    it("asks for a decision before saving when only duplicates are left", async () => {
      serve({ "/api/statement-imports/imp_1": () => jsonResponse(200, anImport([], {}, [cotoDuplicate])) })
      render(<StatementImportReview statementImportId="imp_1" viewerId="usr_lucia" />)
      await groupNamed("Posible duplicado de Coto")

      fireEvent.click(screen.getByRole("button", { name: "Guardar revisión" }))

      expect(await screen.findByRole("alert")).toHaveTextContent("Elegí qué hacer con al menos un posible duplicado.")
      expect(reviewPosts()).toHaveLength(0)
    })
  })

  describe("totals check", () => {
    it("warns under the header with the difference per Currency when the lines don't add up", async () => {
      const mismatch = anImport([kiosco], {
        totalsCheck: {
          status: "MISMATCH",
          currencies: [
            { currency: "ARS", declared: "89500.00", extracted: "88500.00", difference: "1000.00" },
            { currency: "USD", declared: "2.00", extracted: "1.99", difference: "0.01" },
          ],
        },
      })
      serve({ "/api/statement-imports/imp_1": () => jsonResponse(200, mismatch) })
      render(<StatementImportReview statementImportId="imp_1" viewerId="usr_lucia" />)

      const warning = await screen.findByText("Lo que leímos no suma lo mismo que el resumen.")
      const panel = warning.closest("[role=status]") as HTMLElement
      expect(within(panel).getByText(/^Faltan /)).toHaveTextContent(/1\.000,00.*0,01/)
      expect(panel.compareDocumentPosition(screen.getByRole("heading", { name: "Por revisar" }))).toBe(
        Node.DOCUMENT_POSITION_FOLLOWING
      )
    })

    it("stays quiet when the lines match the Statement", async () => {
      const matches = anImport([kiosco], {
        totalsCheck: {
          status: "MATCHES",
          currencies: [{ currency: "ARS", declared: "88500.00", extracted: "88500.00", difference: "0.00" }],
        },
      })
      serve({ "/api/statement-imports/imp_1": () => jsonResponse(200, matches) })
      render(<StatementImportReview statementImportId="imp_1" viewerId="usr_lucia" />)
      await groupNamed("Kiosco El Pato")

      expect(screen.queryByText("Lo que leímos no suma lo mismo que el resumen.")).not.toBeInTheDocument()
    })
  })

  describe("undoing the import", () => {
    function deletes() {
      return vi.mocked(fetch).mock.calls.filter(([url, init]) => url === "/api/statement-imports/imp_1" && init?.method === "DELETE")
    }

    it("confirms, undoes the import and returns to Gastos", async () => {
      serve({
        "/api/statement-imports/imp_1": (init) =>
          init?.method === "DELETE" ? ({ ok: true, status: 204 } as Response) : jsonResponse(200, anImport([kiosco])),
      })
      render(<StatementImportReview statementImportId="imp_1" viewerId="usr_lucia" />)
      await groupNamed("Kiosco El Pato")

      fireEvent.click(screen.getByRole("button", { name: "Deshacer importación" }))
      expect(await screen.findByText("¿Deshacer esta importación?")).toBeInTheDocument()
      expect(screen.getByText(/Se borran los 5 gastos que cargó\./)).toBeInTheDocument()
      fireEvent.click(screen.getByRole("button", { name: "Sí, deshacer" }))

      await waitFor(() => expect(push).toHaveBeenCalledWith("/gastos"))
      expect(deletes()).toHaveLength(1)
    })

    it("stays on the review and says why when undoing fails", async () => {
      serve({
        "/api/statement-imports/imp_1": (init) =>
          init?.method === "DELETE"
            ? jsonResponse(409, { message: "Esta importación ya se deshizo." })
            : jsonResponse(200, anImport([kiosco])),
      })
      render(<StatementImportReview statementImportId="imp_1" viewerId="usr_lucia" />)
      await groupNamed("Kiosco El Pato")

      fireEvent.click(screen.getByRole("button", { name: "Deshacer importación" }))
      fireEvent.click(await screen.findByRole("button", { name: "Sí, deshacer" }))

      expect(await screen.findByRole("alert")).toHaveTextContent("Esta importación ya se deshizo.")
      expect(push).not.toHaveBeenCalled()
    })

    it("shows an undone import as undone, with nothing to review or undo", async () => {
      const undone = anImport([], { undoneAt: "2026-11-28T13:00:00.000Z", summary: null })
      serve({ "/api/statement-imports/imp_1": () => jsonResponse(200, undone) })
      render(<StatementImportReview statementImportId="imp_1" viewerId="usr_lucia" />)

      expect(await screen.findByText("Deshiciste esta importación")).toBeInTheDocument()
      expect(screen.queryByRole("button", { name: "Deshacer importación" })).not.toBeInTheDocument()
      expect(screen.queryByText("Todo clasificado")).not.toBeInTheDocument()
      expect(screen.getByRole("link", { name: "Volver a Gastos" })).toHaveAttribute("href", "/gastos")
    })
  })
})
