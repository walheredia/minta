import { fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { CardsOverview } from "./cards-overview"
import type { CardAccount, CardAccountsOverview } from "@/lib/card-accounts"
import type { UpcomingInstallment } from "@/lib/statement-imports"

function jsonResponse(status: number, body: unknown) {
  return { ok: status >= 200 && status < 300, status, json: async () => body } as Response
}

/** Answers `fetch` by "METHOD url"; each route repeats its last response. */
function routeFetch(routes: Record<string, Response[]>) {
  vi.mocked(fetch).mockImplementation(async (input, init) => {
    const key = `${init?.method ?? "GET"} ${String(input)}`
    const queue = routes[key]
    if (!queue) throw new Error(`Unexpected fetch: ${key}`)
    return queue.length > 1 ? queue.shift()! : queue[0]
  })
}

function bodyOf(method: string, url: string) {
  const call = vi.mocked(fetch).mock.calls.find(([input, init]) => String(input) === url && init?.method === method)
  return call ? JSON.parse(String(call[1]!.body)) : undefined
}

function anUpcoming(overrides: Partial<UpcomingInstallment>): UpcomingInstallment {
  return {
    id: "up_1",
    cardAccountId: "acc_1",
    merchantName: "Sport 78",
    purchaseDate: "2026-10-13",
    number: 2,
    count: 6,
    amount: "10000",
    currency: "ARS",
    expectedBillingMonth: "2026-11",
    status: "PENDING",
    ...overrides,
  }
}

const bbva: CardAccount = {
  id: "acc_1",
  alias: null,
  displayName: "Visa BBVA",
  issuer: "BBVA",
  accountSuffix: "5150",
  cards: [
    {
      id: "card_1",
      label: "Visa Gold",
      network: "Visa",
      lastFour: "4485",
      additional: false,
      cardholder: { id: "holder_1", name: "Lucia Diaz" },
    },
    {
      id: "card_2",
      label: "Visa Gold",
      network: "Visa",
      lastFour: null,
      additional: true,
      cardholder: { id: "holder_2", name: "Ana Diaz" },
    },
  ],
  recentStatements: [{ id: "imp_1", closingDate: "2026-10-29", dueDate: "2026-11-11" }],
  nextStatement: {
    month: "2026-11",
    ARS: { amount: "19000", declared: "19000", fromInstallments: "14000" },
    USD: { amount: "12", declared: null, fromInstallments: "12" },
  },
  upcomingInstallments: [
    anUpcoming({}),
    anUpcoming({ id: "up_2", merchantName: "Heladería Cadore", number: 3, count: 3, amount: "4000", status: "MISSING" }),
  ],
}

const overview: CardAccountsOverview = {
  commitment: { ARS: "19000", USD: "12" },
  cardAccounts: [bbva],
  cardholders: [
    { id: "holder_1", name: "Lucia Diaz", user: null },
    { id: "holder_2", name: "Ana Diaz", user: null },
  ],
  members: [{ id: "user_1", name: "walter" }],
}

describe("CardsOverview", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", vi.fn())
  })

  it("shows what's committed for the next Statements, ARS and USD in separate tiles", async () => {
    routeFetch({ "GET /api/card-accounts": [jsonResponse(200, overview)] })
    render(<CardsOverview />)

    const tiles = await screen.findByRole("region", { name: "Comprometido para los próximos resúmenes" })
    expect(within(tiles).getByText("$ 19.000,00")).toBeInTheDocument()
    expect(within(tiles).getByText("US$ 12,00")).toBeInTheDocument()
  })

  it("lists each Card Account with its Cards and its next-Statement commitment", async () => {
    routeFetch({ "GET /api/card-accounts": [jsonResponse(200, overview)] })
    render(<CardsOverview />)

    const account = await screen.findByRole("article", { name: "Visa BBVA" })
    expect(within(account).getByText("••4485")).toBeInTheDocument()
    expect(within(account).getByText("adicional")).toBeInTheDocument()
    expect(within(account).getByText(/Próximo resumen · noviembre/i)).toBeInTheDocument()
    expect(within(account).getByText(/cierre 29\/10/i)).toBeInTheDocument()
  })

  it("notes when the Statement's declared figure and the Cuotas pendientes differ", async () => {
    routeFetch({ "GET /api/card-accounts": [jsonResponse(200, overview)] })
    render(<CardsOverview />)

    const account = await screen.findByRole("article", { name: "Visa BBVA" })
    expect(within(account).getByText(/las cuotas que tenemos anotadas suman \$ 14\.000,00/i)).toBeInTheDocument()
  })

  it("renames a Card Account inline", async () => {
    routeFetch({
      "GET /api/card-accounts": [jsonResponse(200, overview)],
      "PATCH /api/card-accounts/acc_1": [jsonResponse(200, { id: "acc_1", alias: "Visa de Lucía" })],
    })
    render(<CardsOverview />)

    fireEvent.click(await screen.findByRole("button", { name: "Cambiar el nombre de Visa BBVA" }))
    fireEvent.change(screen.getByLabelText("Nombre de la cuenta"), { target: { value: "Visa de Lucía" } })
    fireEvent.click(screen.getByRole("button", { name: "Guardar" }))

    expect(await screen.findByRole("article", { name: "Visa de Lucía" })).toBeInTheDocument()
    expect(bodyOf("PATCH", "/api/card-accounts/acc_1")).toEqual({ alias: "Visa de Lucía" })
  })

  it("keeps the edit open with an error when the alias can't be saved", async () => {
    routeFetch({
      "GET /api/card-accounts": [jsonResponse(200, overview)],
      "PATCH /api/card-accounts/acc_1": [jsonResponse(500, {})],
    })
    render(<CardsOverview />)

    fireEvent.click(await screen.findByRole("button", { name: "Cambiar el nombre de Visa BBVA" }))
    fireEvent.change(screen.getByLabelText("Nombre de la cuenta"), { target: { value: "Otra" } })
    fireEvent.click(screen.getByRole("button", { name: "Guardar" }))

    expect(await screen.findByRole("alert")).toHaveTextContent("No pudimos guardar el nombre")
    expect(screen.getByLabelText("Nombre de la cuenta")).toBeInTheDocument()
  })

  it("flags a Cuota pendiente that didn't show up and dismisses it", async () => {
    routeFetch({
      "GET /api/card-accounts": [jsonResponse(200, overview)],
      "POST /api/upcoming-installments/up_2/dismiss": [jsonResponse(200, { id: "up_2", status: "DISMISSED" })],
    })
    render(<CardsOverview />)

    fireEvent.click(await screen.findByRole("button", { name: /Cuotas pendientes/ }))
    const missing = screen.getByRole("listitem", { name: "Heladería Cadore, cuota 3/3" })
    expect(within(missing).getByText("No apareció")).toBeInTheDocument()
    expect(within(screen.getByRole("listitem", { name: "Sport 78, cuota 2/6" })).queryByRole("button")).toBeNull()

    fireEvent.click(within(missing).getByRole("button", { name: "Descartar" }))

    await waitFor(() => expect(screen.queryByRole("listitem", { name: "Heladería Cadore, cuota 3/3" })).toBeNull())
    expect(screen.getByRole("listitem", { name: "Sport 78, cuota 2/6" })).toBeInTheDocument()
  })

  it("renames a Cardholder", async () => {
    routeFetch({
      "GET /api/card-accounts": [jsonResponse(200, overview)],
      "PATCH /api/cardholders/holder_1": [jsonResponse(200, { id: "holder_1", name: "Lu", user: null })],
    })
    render(<CardsOverview />)

    fireEvent.click(await screen.findByRole("button", { name: "Cambiar el nombre de Lucia Diaz" }))
    fireEvent.change(screen.getByLabelText("Nombre del titular"), { target: { value: "Lu" } })
    fireEvent.click(screen.getByRole("button", { name: "Guardar" }))

    const titulares = screen.getByRole("region", { name: "Titulares" })
    expect(await within(titulares).findByText("Lu")).toBeInTheDocument()
    expect(bodyOf("PATCH", "/api/cardholders/holder_1")).toEqual({ name: "Lu" })
  })

  it("offers to link Cardholders only when the Household has other Users", async () => {
    routeFetch({ "GET /api/card-accounts": [jsonResponse(200, overview)] })
    const { unmount } = render(<CardsOverview />)
    await screen.findByRole("region", { name: "Titulares" })
    expect(screen.queryByLabelText("Usuario de Minta de Lucia Diaz")).toBeNull()
    unmount()

    routeFetch({
      "GET /api/card-accounts": [
        jsonResponse(200, { ...overview, members: [...overview.members, { id: "user_2", name: "ana" }] }),
      ],
      "PATCH /api/cardholders/holder_2": [
        jsonResponse(200, { id: "holder_2", name: "Ana Diaz", user: { id: "user_2", name: "ana" } }),
      ],
    })
    render(<CardsOverview />)

    fireEvent.change(await screen.findByLabelText("Usuario de Minta de Ana Diaz"), {
      target: { value: "user_2" },
    })

    await waitFor(() => expect(bodyOf("PATCH", "/api/cardholders/holder_2")).toEqual({ userId: "user_2" }))
  })

  it("points to Gastos when nothing was imported yet", async () => {
    routeFetch({
      "GET /api/card-accounts": [
        jsonResponse(200, { commitment: { ARS: null, USD: null }, cardAccounts: [], cardholders: [], members: [] }),
      ],
    })
    render(<CardsOverview />)

    expect(await screen.findByText("Todavía no importaste resúmenes")).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "Importar un resumen" })).toHaveAttribute("href", "/gastos")
  })

  it("shows an error with a retry when the cards can't be loaded", async () => {
    routeFetch({
      "GET /api/card-accounts": [jsonResponse(500, {}), jsonResponse(200, overview)],
    })
    render(<CardsOverview />)

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "No pudimos cargar tus tarjetas. Algo falló de nuestro lado. Probá otra vez."
    )
    fireEvent.click(screen.getByRole("button", { name: "Reintentar" }))

    expect(await screen.findByRole("article", { name: "Visa BBVA" })).toBeInTheDocument()
  })

  it("asks to check the connection when the server can't be reached", async () => {
    vi.mocked(fetch).mockRejectedValue(new TypeError("Failed to fetch"))
    render(<CardsOverview />)

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "No pudimos cargar tus tarjetas. Revisá tu conexión y probá otra vez."
    )
  })

  it("shows the commitment per Currency as stat tiles", async () => {
    routeFetch({ "GET /api/card-accounts": [jsonResponse(200, overview)] })
    render(<CardsOverview />)

    expect(await screen.findByTestId("commitment-ARS")).toHaveTextContent(/19\.000,00/)
    expect(screen.getByTestId("commitment-USD")).toHaveTextContent(/12,00/)
  })
})
