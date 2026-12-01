import { fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { ExpensesManager } from "./expenses-manager"
import type { StatementImport } from "@/lib/statement-imports"

function jsonResponse(status: number, body: unknown) {
  return { ok: status >= 200 && status < 300, status, json: async () => body } as Response
}

/** A whole history in one page: `GET /api/expenses` with nothing after it. */
function onePage(items: unknown[]) {
  return jsonResponse(200, { items, nextCursor: null })
}

const ACTIVE_IMPORTS = "GET /api/statement-imports?active=true"
const PASSWORD_URL = "/api/statement-imports/imp_1/password"

/** Answers `fetch` by "METHOD url", in order, repeating the last response. */
function routeFetch(routes: Record<string, Response[]>) {
  vi.mocked(fetch).mockImplementation(async (input, init) => {
    const key = `${init?.method ?? "GET"} ${String(input)}`
    const queue = routes[key]
    if (!queue) throw new Error(`Unexpected fetch: ${key}`)
    return queue.length > 1 ? queue.shift()! : queue[0]
  })
}

function passwordCalls() {
  return vi.mocked(fetch).mock.calls.filter(([input]) => String(input) === PASSWORD_URL)
}

const waiting: StatementImport = {
  id: "imp_1",
  status: "NEEDS_PASSWORD",
  kind: "PDF",
  imageCount: 0,
  fileName: "resumen-bbva.pdf",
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

async function waitingCard() {
  const headline = await screen.findByText("Tu PDF tiene contraseña")
  return headline.closest("li")!
}

function submitPassword(card: HTMLElement, password: string) {
  fireEvent.change(within(card).getByLabelText("Contraseña del PDF"), { target: { value: password } })
  fireEvent.click(within(card).getByRole("button", { name: "Abrir" }))
}

describe("A Statement Import waiting for its PDF's password", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", vi.fn())
    window.localStorage.clear()
  })

  it("asks for the password next to the file name", async () => {
    routeFetch({
      "GET /api/expenses": [onePage([])],
      [ACTIVE_IMPORTS]: [jsonResponse(200, [waiting])],
    })

    render(<ExpensesManager viewerId="user_1" />)

    const card = await waitingCard()
    expect(within(card).getByText("resumen-bbva.pdf")).toBeInTheDocument()
    const field = within(card).getByLabelText("Contraseña del PDF")
    expect(field).toHaveAttribute("type", "password")
    expect(within(card).queryByRole("button", { name: /ocultar/i })).not.toBeInTheDocument()
  })

  it("sends the password and shows the import being read once it opens", async () => {
    routeFetch({
      "GET /api/expenses": [onePage([])],
      [ACTIVE_IMPORTS]: [jsonResponse(200, [waiting]), jsonResponse(200, [{ ...waiting, status: "PROCESSING" }])],
      [`POST ${PASSWORD_URL}`]: [jsonResponse(202, { id: "imp_1", status: "PROCESSING" })],
    })
    render(<ExpensesManager viewerId="user_1" />)

    submitPassword(await waitingCard(), "20123456")

    expect(await screen.findByText("Leyendo tu resumen…")).toBeInTheDocument()
    expect(screen.queryByLabelText("Contraseña del PDF")).not.toBeInTheDocument()
    const [, init] = passwordCalls()[0]
    expect(init?.method).toBe("POST")
    expect(JSON.parse(String(init?.body))).toEqual({ password: "20123456" })
  })

  it("keeps asking after a wrong password, saying so", async () => {
    routeFetch({
      "GET /api/expenses": [onePage([])],
      [ACTIVE_IMPORTS]: [jsonResponse(200, [waiting])],
      [`POST ${PASSWORD_URL}`]: [
        jsonResponse(422, { message: "La contraseña no es correcta. Probá otra vez.", statusCode: 422 }),
      ],
    })
    render(<ExpensesManager viewerId="user_1" />)
    const card = await waitingCard()

    submitPassword(card, "otra")

    const error = await within(card).findByRole("alert")
    expect(error).toHaveTextContent("La contraseña no es correcta. Probá otra vez.")
    const field = within(card).getByLabelText("Contraseña del PDF")
    expect(field).toHaveAttribute("aria-invalid", "true")
    expect(field).toHaveValue("")
  })

  it("does not send an empty password", async () => {
    routeFetch({
      "GET /api/expenses": [onePage([])],
      [ACTIVE_IMPORTS]: [jsonResponse(200, [waiting])],
    })
    render(<ExpensesManager viewerId="user_1" />)
    const card = await waitingCard()

    fireEvent.click(within(card).getByRole("button", { name: "Abrir" }))

    expect(await within(card).findByRole("alert")).toHaveTextContent("Escribí la contraseña del PDF.")
    expect(passwordCalls()).toHaveLength(0)
  })

  it("says so when the password can't be sent", async () => {
    routeFetch({
      "GET /api/expenses": [onePage([])],
      [ACTIVE_IMPORTS]: [jsonResponse(200, [waiting])],
    })
    render(<ExpensesManager viewerId="user_1" />)
    const card = await waitingCard()
    vi.mocked(fetch).mockRejectedValueOnce(new TypeError("Failed to fetch"))

    submitPassword(card, "20123456")

    await waitFor(() => {
      expect(within(card).getByRole("alert")).toHaveTextContent(
        "Sin conexión con el servidor. Revisá tu internet y probá otra vez."
      )
    })
  })
})
