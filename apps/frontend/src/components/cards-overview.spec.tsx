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

/** Text with the non-breaking spaces of formatted amounts as plain spaces. */
function spaced(text: string | null) {
  return text?.replace(/\s/g, " ") ?? null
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
  recentStatements: [
    {
      id: "imp_1",
      closingDate: "2026-10-29",
      dueDate: "2026-11-11",
      balanceDue: { ARS: "19000.00", USD: "12.00" },
      payment: null,
    },
  ],
  commitments: [
    {
      month: "2026-12",
      kind: "floor",
      statementId: null,
      ARS: { amount: "19000.00", declared: "19000.00", fromInstallments: "14000.00" },
      USD: { amount: "12.00", declared: null, fromInstallments: "12.00" },
    },
    {
      month: "2027-01",
      kind: "floor",
      statementId: null,
      ARS: { amount: "10000.00", declared: "10000.00", fromInstallments: "10000.00" },
      USD: null,
    },
    {
      month: "2027-03",
      kind: "floor",
      statementId: null,
      ARS: { amount: "10000.00", declared: null, fromInstallments: "10000.00" },
      USD: null,
    },
  ],
  missingStatementMonth: "2026-11",
  upcomingInstallments: [
    anUpcoming({}),
    anUpcoming({ id: "up_2", merchantName: "Heladería Cadore", number: 3, count: 3, amount: "4000", status: "MISSING" }),
  ],
}

const galicia: CardAccount = {
  ...bbva,
  id: "acc_2",
  displayName: "Visa Galicia",
  issuer: "Galicia",
  accountSuffix: "4821",
  cards: [bbva.cards[0]],
  recentStatements: [
    {
      id: "imp_2",
      closingDate: "2026-11-28",
      dueDate: "2026-12-10",
      balanceDue: { ARS: "96800.50", USD: null },
      payment: null,
    },
  ],
  commitments: [
    {
      month: "2026-12",
      kind: "due",
      statementId: "imp_2",
      ARS: { amount: "96800.50", declared: null, fromInstallments: null },
      USD: null,
    },
  ],
  missingStatementMonth: null,
  upcomingInstallments: [],
}

const overview: CardAccountsOverview = {
  commitment: {
    currentMonth: "2026-12",
    months: [
      {
        month: "2026-12",
        ARS: { paid: null, due: "96800.50", floor: "19000.00" },
        USD: { paid: null, due: null, floor: "12.00" },
      },
      { month: "2027-01", ARS: { paid: null, due: null, floor: "10000.00" }, USD: null },
      { month: "2027-02", ARS: null, USD: null },
      { month: "2027-03", ARS: { paid: null, due: null, floor: "10000.00" }, USD: null },
    ],
  },
  cardAccounts: [bbva, galicia],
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

  it("charts this month and the next two per Currency, adding up every Card Account", async () => {
    routeFetch({ "GET /api/card-accounts": [jsonResponse(200, overview)] })
    render(<CardsOverview />)

    const pesos = await screen.findByRole("list", { name: "En pesos" })
    const bars = within(pesos).getAllByRole("listitem")
    expect(bars.map((bar) => spaced(bar.getAttribute("aria-label")))).toEqual([
      "diciembre: $ 96.800,50 a pagar, $ 19.000,00 mínimo",
      "enero 2027: $ 10.000,00 mínimo",
      "febrero 2027: nada",
    ])
    expect(within(bars[0]).getByText("$ 115.800,50")).toBeInTheDocument()

    const dollars = screen.getByRole("list", { name: "En dólares" })
    expect(spaced(within(dollars).getAllByRole("listitem")[0].getAttribute("aria-label"))).toBe(
      "diciembre: US$ 12,00 mínimo"
    )
    expect(screen.getByText("Lo mínimo es lo que ya está en cuotas. Las compras nuevas se suman.")).toBeInTheDocument()
  })

  it("leaves out a Currency with nothing committed in those months", async () => {
    const pesosOnly: CardAccountsOverview = {
      ...overview,
      commitment: {
        currentMonth: "2026-12",
        months: [
          { month: "2026-12", ARS: { paid: null, due: "96800.50", floor: null }, USD: null },
          { month: "2027-01", ARS: null, USD: null },
          { month: "2027-02", ARS: null, USD: null },
        ],
      },
      cardAccounts: [galicia],
    }
    routeFetch({ "GET /api/card-accounts": [jsonResponse(200, pesosOnly)] })
    render(<CardsOverview />)

    expect(await screen.findByRole("list", { name: "En pesos" })).toBeInTheDocument()
    expect(screen.queryByRole("list", { name: "En dólares" })).not.toBeInTheDocument()
    expect(screen.queryByText(/Lo mínimo es lo que ya está en cuotas/)).not.toBeInTheDocument()
  })

  it("says so when nothing is committed", async () => {
    const nothing: CardAccountsOverview = {
      ...overview,
      commitment: {
        currentMonth: "2026-12",
        months: [
          { month: "2026-12", ARS: null, USD: null },
          { month: "2027-01", ARS: null, USD: null },
          { month: "2027-02", ARS: null, USD: null },
        ],
      },
      cardAccounts: [{ ...galicia, commitments: [] }],
    }
    routeFetch({ "GET /api/card-accounts": [jsonResponse(200, nothing)] })
    render(<CardsOverview />)

    expect(await screen.findByText("No tenés nada comprometido para estos meses.")).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Ver detalle" })).not.toBeInTheDocument()
  })

  it("details each Card Account month by month, up to the last known one, with a total", async () => {
    routeFetch({ "GET /api/card-accounts": [jsonResponse(200, overview)] })
    render(<CardsOverview />)

    fireEvent.click(await screen.findByRole("button", { name: "Ver detalle" }))

    const table = screen.getByRole("table", { name: "Compromisos por cuenta de tarjeta y mes" })
    expect(within(table).getAllByRole("columnheader").map((header) => header.textContent)).toEqual([
      "Cuenta",
      "diciembre",
      "enero 2027",
      "febrero 2027",
      "marzo 2027",
    ])
    const bbvaRow = within(table).getByRole("row", { name: /Visa BBVA/ })
    expect(within(bbvaRow).getAllByRole("cell")[0]).toHaveTextContent("$ 19.000,00US$ 12,00mínimo")
    const galiciaRow = within(table).getByRole("row", { name: /Visa Galicia/ })
    expect(within(galiciaRow).getAllByRole("cell")[0]).toHaveTextContent("$ 96.800,50a pagar")
    const totalRow = within(table).getByRole("row", { name: /Total/ })
    expect(within(totalRow).getAllByRole("cell").map((cell) => spaced(cell.textContent))).toEqual([
      "$ 115.800,50US$ 12,00",
      "$ 10.000,00",
      "—",
      "$ 10.000,00",
    ])

    fireEvent.click(screen.getByRole("button", { name: "Ocultar detalle" }))
    expect(screen.queryByRole("table")).not.toBeInTheDocument()
  })

  it("notes in the detail when a Statement's declared figure and the Cuotas pendientes differ", async () => {
    routeFetch({ "GET /api/card-accounts": [jsonResponse(200, overview)] })
    render(<CardsOverview />)

    fireEvent.click(await screen.findByRole("button", { name: "Ver detalle" }))

    expect(
      screen.getByText(
        "Visa BBVA, diciembre: el último resumen dice $ 19.000,00 y las cuotas que tenemos anotadas suman $ 14.000,00."
      )
    ).toBeInTheDocument()
  })

  it("lists each Card Account with its Cards and Statements", async () => {
    routeFetch({ "GET /api/card-accounts": [jsonResponse(200, overview)] })
    render(<CardsOverview />)

    const account = await screen.findByRole("article", { name: "Visa BBVA" })
    expect(within(account).getByText("••4485")).toBeInTheDocument()
    expect(within(account).getByText("adicional")).toBeInTheDocument()
    expect(within(account).getByText(/cierre 29\/10/i)).toBeInTheDocument()
    expect(within(account).queryByText(/Próximo resumen/i)).not.toBeInTheDocument()
  })

  it("points to Gastos when a Card Account's Statement closed and wasn't imported", async () => {
    routeFetch({ "GET /api/card-accounts": [jsonResponse(200, overview)] })
    render(<CardsOverview />)

    const account = await screen.findByRole("article", { name: "Visa BBVA" })
    expect(account).toHaveTextContent("Ya cerró el resumen de noviembre. Importalo para ver lo que tenés que pagar.")
    expect(within(account).getByRole("link", { name: "Importalo" })).toHaveAttribute("href", "/gastos")
    expect(screen.getByRole("article", { name: "Visa Galicia" })).not.toHaveTextContent(/Ya cerró/)
  })

  it("says whether each Statement was paid", async () => {
    const paidGalicia: CardAccount = {
      ...galicia,
      recentStatements: [
        {
          id: "imp_2",
          closingDate: "2026-11-28",
          dueDate: "2026-12-10",
          balanceDue: { ARS: "96800.50", USD: "1.99" },
          payment: { amountArs: "50000.00", amountUsd: "1.99", kind: "PARTIAL", paidOn: "2026-12-05" },
        },
        {
          id: "imp_3",
          closingDate: "2026-10-28",
          dueDate: "2026-11-10",
          balanceDue: { ARS: "80000.00", USD: null },
          payment: { amountArs: "80000.00", amountUsd: null, kind: "FULL", paidOn: "2026-11-10" },
        },
      ],
    }
    routeFetch({ "GET /api/card-accounts": [jsonResponse(200, { ...overview, cardAccounts: [bbva, paidGalicia] })] })
    render(<CardsOverview />)

    const account = await screen.findByRole("article", { name: "Visa Galicia" })
    const rows = within(within(account).getByRole("region", { name: "Últimos resúmenes" })).getAllByRole("listitem")
    expect(spaced(rows[0].textContent)).toContain("Pago parcial · $ 50.000,00 + US$ 1,99")
    expect(spaced(rows[1].textContent)).toContain("Pagado · $ 80.000,00")
    expect(screen.getByRole("article", { name: "Visa BBVA" })).toHaveTextContent("Sin pagar")
  })

  it("records a Statement Payment in pesos and dollars, then reloads the Commitment", async () => {
    const paid: CardAccountsOverview = {
      ...overview,
      commitment: {
        ...overview.commitment,
        months: [
          {
            month: "2026-12",
            ARS: { paid: "99000.00", due: null, floor: "19000.00" },
            USD: { paid: "1.99", due: null, floor: "12.00" },
          },
          ...overview.commitment.months.slice(1),
        ],
      },
      cardAccounts: [
        bbva,
        {
          ...galicia,
          recentStatements: [
            {
              ...galicia.recentStatements[0],
              payment: { amountArs: "99000.00", amountUsd: "1.99", kind: "PARTIAL", paidOn: "2026-12-05" },
            },
          ],
        },
      ],
    }
    routeFetch({
      "GET /api/card-accounts": [jsonResponse(200, overview), jsonResponse(200, paid)],
      "PUT /api/statement-imports/imp_2/payment": [
        jsonResponse(200, { amountArs: "99000.00", amountUsd: "1.99", kind: "PARTIAL", paidOn: "2026-12-05" }),
      ],
    })
    render(<CardsOverview />)

    const account = await screen.findByRole("article", { name: "Visa Galicia" })
    fireEvent.click(within(account).getByRole("button", { name: "Registrar pago del resumen con cierre 28/11" }))
    const form = within(account).getByRole("form", { name: "Pago del resumen con cierre 28/11" })
    fireEvent.change(within(form).getByLabelText("Pagaste en pesos"), { target: { value: "99000" } })
    fireEvent.change(within(form).getByLabelText("Pagaste en dólares"), { target: { value: "1.99" } })
    fireEvent.click(within(form).getByLabelText("Pago parcial"))
    fireEvent.change(within(form).getByLabelText("Fecha del pago"), { target: { value: "2026-12-05" } })
    fireEvent.click(within(form).getByRole("button", { name: "Guardar pago" }))

    await waitFor(() => expect(within(account).queryByRole("form")).not.toBeInTheDocument())
    expect(bodyOf("PUT", "/api/statement-imports/imp_2/payment")).toEqual({
      amountArs: "99000",
      amountUsd: "1.99",
      kind: "PARTIAL",
      paidOn: "2026-12-05",
    })
    expect(spaced(within(account).getByRole("region", { name: "Últimos resúmenes" }).textContent)).toContain(
      "Pago parcial · $ 99.000,00 + US$ 1,99"
    )
    const december = within(screen.getByRole("list", { name: "En pesos" })).getAllByRole("listitem")[0]
    expect(spaced(december.getAttribute("aria-label"))).toBe("diciembre: $ 99.000,00 pagado, $ 19.000,00 mínimo")
  })

  it("starts a full payment from what the Statement asks for, and fills it again when going back to Pago total", async () => {
    routeFetch({ "GET /api/card-accounts": [jsonResponse(200, overview)] })
    render(<CardsOverview />)

    const account = await screen.findByRole("article", { name: "Visa BBVA" })
    fireEvent.click(within(account).getByRole("button", { name: /Registrar pago/ }))
    const pesos = within(account).getByLabelText("Pagaste en pesos")
    const dollars = within(account).getByLabelText("Pagaste en dólares")
    expect(within(account).getByLabelText("Pago total")).toBeChecked()
    expect(pesos).toHaveValue(19000)
    expect(dollars).toHaveValue(12)
    expect(spaced(within(account).getByRole("form").textContent)).toContain("El resumen pide $ 19.000,00 y US$ 12,00.")

    fireEvent.click(within(account).getByLabelText("Pago parcial"))
    fireEvent.change(pesos, { target: { value: "5000" } })
    fireEvent.change(dollars, { target: { value: "" } })
    expect(pesos).toHaveValue(5000)

    fireEvent.click(within(account).getByLabelText("Pago total"))
    expect(pesos).toHaveValue(19000)
    expect(dollars).toHaveValue(12)
  })

  it("asks for an amount before saving a payment", async () => {
    routeFetch({ "GET /api/card-accounts": [jsonResponse(200, overview)] })
    render(<CardsOverview />)

    const account = await screen.findByRole("article", { name: "Visa Galicia" })
    fireEvent.click(within(account).getByRole("button", { name: /Registrar pago/ }))
    fireEvent.change(within(account).getByLabelText("Pagaste en pesos"), { target: { value: "" } })
    fireEvent.click(within(account).getByRole("button", { name: "Guardar pago" }))

    expect(within(account).getByRole("alert")).toHaveTextContent(
      "Escribí cuánto pagaste en pesos, en dólares o en los dos."
    )
    expect(within(account).getByLabelText("Pagaste en pesos")).toHaveAttribute("aria-invalid", "true")
    expect(vi.mocked(fetch).mock.calls.some(([, init]) => init?.method === "PUT")).toBe(false)
  })

  it("keeps the payment form open with the server's message when it can't be saved", async () => {
    routeFetch({
      "GET /api/card-accounts": [jsonResponse(200, overview)],
      "PUT /api/statement-imports/imp_2/payment": [
        jsonResponse(400, { message: ["La fecha del pago no puede ser futura."] }),
      ],
    })
    render(<CardsOverview />)

    const account = await screen.findByRole("article", { name: "Visa Galicia" })
    fireEvent.click(within(account).getByRole("button", { name: /Registrar pago/ }))
    fireEvent.change(within(account).getByLabelText("Pagaste en pesos"), { target: { value: "99000" } })
    fireEvent.click(within(account).getByRole("button", { name: "Guardar pago" }))

    expect(await within(account).findByRole("alert")).toHaveTextContent("La fecha del pago no puede ser futura.")
    expect(within(account).getByRole("form", { name: /Pago del resumen/ })).toBeInTheDocument()
  })

  it("edits a recorded payment with its values, and removes it after confirming", async () => {
    const recorded: CardAccount = {
      ...galicia,
      recentStatements: [
        {
          ...galicia.recentStatements[0],
          payment: { amountArs: "99000.00", amountUsd: null, kind: "FULL", paidOn: "2026-12-05" },
        },
      ],
    }
    const withPayment = { ...overview, cardAccounts: [bbva, recorded] }
    routeFetch({
      "GET /api/card-accounts": [jsonResponse(200, withPayment), jsonResponse(200, overview)],
      "DELETE /api/statement-imports/imp_2/payment": [jsonResponse(204, null)],
    })
    render(<CardsOverview />)

    const account = await screen.findByRole("article", { name: "Visa Galicia" })
    fireEvent.click(within(account).getByRole("button", { name: "Editar pago del resumen con cierre 28/11" }))
    expect(within(account).getByLabelText("Pagaste en pesos")).toHaveValue(99000)
    expect(within(account).getByLabelText("Pago total")).toBeChecked()
    fireEvent.click(within(account).getByRole("button", { name: "Borrar pago" }))
    expect(vi.mocked(fetch).mock.calls.some(([, init]) => init?.method === "DELETE")).toBe(false)
    fireEvent.click(within(account).getByRole("button", { name: "Sí, borrar el pago" }))

    await waitFor(() => expect(within(account).getByText("Sin pagar")).toBeInTheDocument())
    expect(within(account).queryByRole("form")).not.toBeInTheDocument()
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
})
