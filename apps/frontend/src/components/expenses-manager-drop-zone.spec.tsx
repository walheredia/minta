import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { ExpensesManager } from "./expenses-manager"
import type { StatementImport } from "@/lib/statement-imports"

vi.mock("@/lib/heic-to-jpeg", () => ({
  heicToJpeg: vi.fn(async (file: File) =>
    new File(["jpeg bytes"], file.name.replace(/\.heic$/i, ".jpg"), { type: "image/jpeg" })
  ),
}))

function jsonResponse(status: number, body: unknown) {
  return { ok: status >= 200 && status < 300, status, json: async () => body } as Response
}

/** A whole history in one page: `GET /api/expenses` with nothing after it. */
function onePage(items: unknown[]) {
  return jsonResponse(200, { items, nextCursor: null })
}

const ACTIVE_IMPORTS = "GET /api/statement-imports?active=true"
const emptySummary = {
  month: "2026-01",
  totalCount: 0,
  currencies: { ARS: { total: "0.00", count: 0 }, USD: { total: "0.00", count: 0 } },
}

function routeFetch(routes: Record<string, Response[]>) {
  vi.mocked(fetch).mockImplementation(async (input, init) => {
    const key = `${init?.method ?? "GET"} ${String(input)}`
    const queue = routes[key]
    if (!queue) throw new Error(`Unexpected fetch: ${key}`)
    return queue.length > 1 ? queue.shift()! : queue[0]
  })
}

function uploads() {
  return vi.mocked(fetch).mock.calls.filter(([input]) => String(input) === "/api/statement-imports")
}

function uploadedNames(call = 0): string[] {
  const body = uploads()[call][1]?.body as FormData
  return body.getAll("files").map((file) => (file as File).name)
}

const pdf = (name = "resumen.pdf") => new File(["%PDF-1.7"], name, { type: "application/pdf" })
const png = (name: string) => new File(["png"], name, { type: "image/png" })

const processing = (id: string, fileName: string, extra: Partial<StatementImport> = {}): StatementImport => ({
  id,
  status: "PROCESSING",
  kind: "PDF",
  imageCount: 0,
  fileName,
  failureReason: null,
  createdAt: "2026-11-28T12:00:00.000Z",
  finishedAt: null,
  statement: null,
  summary: null,
  totalsCheck: null,
  undoneAt: null,
  hasPayment: false,
  created: { cardAccounts: [], cards: [], cardholders: [], upcomingInstallments: [] },
  ...extra,
})

async function renderGastos(routes: Record<string, Response[]> = {}) {
  routeFetch({
    "GET /api/expenses": [onePage([])],
    "GET /api/expenses/summary": [jsonResponse(200, emptySummary)],
    [ACTIVE_IMPORTS]: [jsonResponse(200, [])],
    "POST /api/statement-imports": [jsonResponse(202, [{ id: "imp_1", status: "PROCESSING" }])],
    ...routes,
  })
  render(<ExpensesManager viewerId="user_1" importPollIntervalMs={10_000} />)
  await screen.findByText("Todavía no cargaste ningún gasto.")
}

function dragFiles(type: "dragEnter" | "dragOver" | "dragLeave" | "drop", files: File[] = []) {
  fireEvent[type](document.body, { dataTransfer: { types: ["Files"], files } })
}

function pick(files: File[]) {
  fireEvent.change(screen.getByLabelText("Elegir resumen en PDF o capturas"), { target: { files } })
}

describe("ExpensesManager: dropping and picking Statement files", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", vi.fn())
    window.localStorage.clear()
  })

  it("shows the drop overlay while files are dragged over the page, and hides it when they leave", async () => {
    await renderGastos()

    dragFiles("dragEnter")
    expect(screen.getByText("Soltá el resumen para importarlo")).toBeInTheDocument()
    expect(screen.getByText("PDF o capturas · hasta 5 archivos")).toBeInTheDocument()

    dragFiles("dragLeave")
    expect(screen.queryByText("Soltá el resumen para importarlo")).not.toBeInTheDocument()
  })

  it("refuses drops with the limit message once both monthly quotas are spent", async () => {
    await renderGastos({
      "GET /api/statement-imports/quota": [
        jsonResponse(200, {
          pdf: { used: 10, limit: 10 },
          images: { used: 50, limit: 50 },
          resetsOn: "2026-12-01",
        }),
      ],
    })
    await waitFor(() => expect(screen.getByRole("button", { name: "Importar resumen" })).toBeDisabled())

    const limit = "Llegaste al límite de este mes. Se renueva el 1/12."
    // The quota line under the button already says it.
    expect(screen.getAllByText(limit)).toHaveLength(1)

    dragFiles("dragEnter")
    expect(screen.getAllByText(limit)).toHaveLength(2)
    expect(screen.queryByText("Soltá el resumen para importarlo")).not.toBeInTheDocument()

    await act(async () => dragFiles("drop", [pdf("galicia.pdf")]))

    expect(uploads()).toHaveLength(0)
    expect(screen.getAllByText(limit)).toHaveLength(1)
  })

  it("ignores drags that carry no files, like selected text", async () => {
    await renderGastos()

    fireEvent.dragEnter(document.body, { dataTransfer: { types: ["text/plain"], files: [] } })

    expect(screen.queryByText("Soltá el resumen para importarlo")).not.toBeInTheDocument()
  })

  it("uploads the dropped files in one request and shows a status card per import", async () => {
    await renderGastos({
      [ACTIVE_IMPORTS]: [
        jsonResponse(200, []),
        jsonResponse(200, [
          processing("imp_3", "captura-1.png", { kind: "IMAGES", imageCount: 2 }),
          processing("imp_2", "naranja.pdf"),
          processing("imp_1", "galicia.pdf"),
        ]),
      ],
      "POST /api/statement-imports": [
        jsonResponse(202, [
          { id: "imp_1", status: "PROCESSING" },
          { id: "imp_2", status: "PROCESSING" },
          { id: "imp_3", status: "PROCESSING" },
        ]),
      ],
    })

    dragFiles("dragEnter")
    await act(async () => dragFiles("drop", [pdf("galicia.pdf"), pdf("naranja.pdf"), png("captura-1.png"), png("captura-2.png")]))

    const cards = within(await screen.findByRole("list", { name: "Importaciones de resúmenes" }))
    await waitFor(() => expect(cards.getAllByText("Leyendo tu resumen…")).toHaveLength(3))
    expect(cards.getByText("galicia.pdf")).toBeInTheDocument()
    expect(cards.getByText("naranja.pdf")).toBeInTheDocument()
    expect(cards.getByText("2 capturas")).toBeInTheDocument()
    expect(uploads()).toHaveLength(1)
    expect(uploadedNames()).toEqual(["galicia.pdf", "naranja.pdf", "captura-1.png", "captura-2.png"])
    expect(screen.queryByText("Soltá el resumen para importarlo")).not.toBeInTheDocument()
  })

  it("refuses an unsupported dropped file inline and starts nothing", async () => {
    await renderGastos()

    dragFiles("dragEnter")
    await act(async () => dragFiles("drop", [pdf(), new File(["x"], "notas.docx", { type: "application/msword" })]))

    expect(await screen.findByRole("alert")).toHaveTextContent(
      '«notas.docx» no es un PDF ni una imagen. Subí el resumen en PDF o capturas.'
    )
    expect(uploads()).toHaveLength(0)
  })

  it("refuses more than 5 files at once", async () => {
    await renderGastos()

    pick([1, 2, 3, 4, 5, 6].map((n) => png(`captura-${n}.png`)))

    expect(await screen.findByRole("alert")).toHaveTextContent("Podés importar hasta 5 archivos a la vez.")
    expect(uploads()).toHaveLength(0)
  })

  it("refuses an oversize file before uploading it", async () => {
    await renderGastos()

    const huge = png("enorme.png")
    Object.defineProperty(huge, "size", { value: 6 * 1024 * 1024 })
    pick([huge])

    expect(await screen.findByRole("alert")).toHaveTextContent('«enorme.png» pesa más de 5 MB.')
    expect(uploads()).toHaveLength(0)
  })

  it("converts iPhone photos (HEIC) to JPEG before uploading them", async () => {
    await renderGastos()

    pick([new File(["heic"], "IMG_0001.HEIC", { type: "image/heic" }), png("captura.png")])

    await waitFor(() => expect(uploads()).toHaveLength(1))
    const body = uploads()[0][1]?.body as FormData
    const [converted] = body.getAll("files") as File[]
    expect(converted.name).toBe("IMG_0001.jpg")
    expect(converted.type).toBe("image/jpeg")
  })

  it("clears an earlier error once a valid upload goes through", async () => {
    await renderGastos()

    pick([new File(["x"], "notas.txt", { type: "text/plain" })])
    expect(await screen.findByRole("alert")).toBeInTheDocument()

    pick([pdf()])
    await waitFor(() => expect(uploads()).toHaveLength(1))
    await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument())
  })
})
