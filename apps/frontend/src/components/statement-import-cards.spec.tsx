import { fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"
import { StatementImportCards } from "./statement-import-cards"
import type { StatementImport } from "@/lib/statement-imports"

function anImport(overrides: Partial<StatementImport>): StatementImport {
  return {
    id: "imp_1",
    status: "PROCESSING",
    kind: "PDF",
    imageCount: 0,
    fileName: "resumen-galicia.pdf",
    failureReason: null,
    createdAt: "2026-11-28T12:00:00.000Z",
    finishedAt: null,
    statement: null,
    summary: null,
    totalsCheck: null,
    undoneAt: null,
    hasPayment: false,
    created: { cardAccounts: [], cards: [], cardholders: [], upcomingInstallments: [] },
    ...overrides,
  }
}

const completed = anImport({
  status: "COMPLETED",
  finishedAt: "2026-11-28T12:01:00.000Z",
  statement: {
    cardAccount: { id: "acc_1", issuer: "Galicia", alias: null, displayName: "Visa Galicia" },
    closingDate: "2026-11-28",
    dueDate: "2026-12-10",
    currencies: ["ARS", "USD"],
  },
  summary: {
    expenseCount: 23,
    pendingReviewCount: 0,
    totals: { ARS: "99800.50", USD: "1.99" },
    refunds: [{ merchantName: "Crédito promoción", date: "2026-11-15", amount: "3000", currency: "ARS" }],
  },
  totalsCheck: {
    status: "MATCHES",
    currencies: [{ currency: "ARS", declared: "96800.50", extracted: "96800.50", difference: "0.00" }],
  },
  created: {
    cardAccounts: [{ id: "acc_1", issuer: "Galicia", displayName: "Visa Galicia" }],
    cards: [{ id: "card_1", label: "Visa Gold", lastFour: "1234", cardholderName: "Ana Perez", additional: false }],
    cardholders: [{ id: "holder_1", name: "Ana Perez" }],
    upcomingInstallments: [],
  },
})

function renderCards(imports: StatementImport[], undoResult: string | null = null) {
  const onDismiss = vi.fn()
  const onRetry = vi.fn()
  const onUndo = vi.fn(async () => undoResult)
  render(
    <StatementImportCards
      imports={imports}
      onDismiss={onDismiss}
      onRetry={onRetry}
      onUndo={onUndo}
      onSubmitPassword={vi.fn()}
    />
  )
  return { onDismiss, onRetry, onUndo }
}

describe("StatementImportCards", () => {
  it("renders nothing when there are no active imports", () => {
    const { container } = render(
      <StatementImportCards
        imports={[]}
        onDismiss={vi.fn()}
        onRetry={vi.fn()}
        onUndo={vi.fn()}
        onSubmitPassword={vi.fn()}
      />
    )

    expect(container).toBeEmptyDOMElement()
  })

  it("says the Statement is being read, with its file name", () => {
    renderCards([anImport({})])

    const card = screen.getByRole("status")
    expect(within(card).getByText("Leyendo tu resumen…")).toBeInTheDocument()
    expect(within(card).getByText("resumen-galicia.pdf")).toBeInTheDocument()
  })

  it("summarizes a completed import and announces what is new", () => {
    renderCards([completed])

    expect(screen.getByText("Visa Galicia · cierre 28/11 · 23 gastos")).toBeInTheDocument()
    expect(screen.getByText("Nuevo: Visa Galicia, Ana Perez")).toBeInTheDocument()
    expect(screen.getByText(/una devolución de \$\s?3\.000,00 no se cargó como gasto/i)).toBeInTheDocument()
  })

  it("doesn't repeat the Cards of a new Card Account, only how many it has", () => {
    renderCards([
      {
        ...completed,
        created: {
          cardAccounts: [{ id: "acc_2", issuer: "BBVA", displayName: "Visa BBVA" }],
          cards: [
            { id: "c1", label: "Visa Gold", lastFour: null, cardholderName: "Maria Lopez", additional: false },
            { id: "c2", label: "Visa Gold", lastFour: null, cardholderName: "Pedro Lopez", additional: true },
          ],
          cardholders: [
            { id: "h1", name: "Maria Lopez" },
            { id: "h2", name: "Pedro Lopez" },
          ],
          upcomingInstallments: [],
        },
      },
    ])

    expect(screen.getByText("Nuevo: Visa BBVA (2 tarjetas), Maria Lopez, Pedro Lopez")).toBeInTheDocument()
  })

  it("announces a new Card on a known Card Account", () => {
    renderCards([
      {
        ...completed,
        created: {
          cardAccounts: [],
          cards: [{ id: "c3", label: "Visa Gold", lastFour: "9876", cardholderName: "Ana Perez", additional: true }],
          cardholders: [],
          upcomingInstallments: [],
        },
      },
    ])

    expect(screen.getByText("Nuevo: Visa Gold ••9876")).toBeInTheDocument()
  })

  it("lets the User dismiss a completed import", () => {
    const { onDismiss } = renderCards([completed])

    fireEvent.click(screen.getByRole("button", { name: "Ocultar Visa Galicia · cierre 28/11 · 23 gastos" }))

    expect(onDismiss).toHaveBeenCalledWith("imp_1")
  })

  it("explains a failure in plain words and offers to try again", () => {
    const { onRetry, onDismiss } = renderCards([
      anImport({
        status: "FAILED",
        failureReason: "No pudimos leer el resumen. Probá otra vez en un rato.",
      }),
    ])

    const card = screen.getByRole("alert")
    expect(within(card).getByText("No pudimos importar el resumen")).toBeInTheDocument()
    expect(within(card).getByText("resumen-galicia.pdf")).toBeInTheDocument()
    expect(within(card).getByText("No pudimos leer el resumen. Probá otra vez en un rato.")).toBeInTheDocument()

    fireEvent.click(within(card).getByRole("button", { name: "Reintentar" }))
    expect(onRetry).toHaveBeenCalled()

    fireEvent.click(within(card).getByRole("button", { name: /ocultar/i }))
    expect(onDismiss).toHaveBeenCalledWith("imp_1")
  })

  it("sends an import ready for review to its review, without a dismiss control", () => {
    renderCards([
      {
        ...completed,
        status: "READY_FOR_REVIEW",
        summary: { ...completed.summary!, pendingReviewCount: 4 },
      },
    ])

    const card = screen.getByRole("status")
    // The headline stays short enough for 390px; what needs review goes beneath.
    expect(within(card).getByText("Visa Galicia · cierre 28/11 · 23 gastos")).toBeInTheDocument()
    expect(within(card).getByText("4 por revisar")).toBeInTheDocument()
    expect(within(card).getByRole("link", { name: "Revisar" })).toHaveAttribute("href", "/gastos/importaciones/imp_1")
    expect(within(card).queryByRole("button", { name: /ocultar/i })).not.toBeInTheDocument()
  })

  it("says how many possible duplicates of hand-entered Expenses an import has", () => {
    const side = { amount: "40000", currency: "ARS" as const, occurredAt: "2026-11-06T00:00:00.000Z", detail: "Coto", category: { id: "c", name: "Supermercado", source: "SYSTEM" as const } }
    const pair = (n: number) => ({
      imported: { ...side, id: `imp_exp_${n}` },
      manual: { ...side, id: `man_exp_${n}`, recordedBy: { id: "usr_ana", name: "Ana" } },
    })
    renderCards([
      { ...completed, id: "one", status: "READY_FOR_REVIEW", review: { groups: [], duplicates: [pair(1)] } },
      { ...completed, id: "two", status: "READY_FOR_REVIEW", review: { groups: [], duplicates: [pair(1), pair(2)] } },
    ])

    expect(screen.getByText("1 gasto puede estar repetido con uno cargado a mano")).toBeInTheDocument()
    expect(screen.getByText("2 gastos pueden estar repetidos con otros cargados a mano")).toBeInTheDocument()
  })

  it("stacks one card per import", () => {
    renderCards([anImport({ id: "a" }), completed])

    expect(screen.getAllByRole("listitem")).toHaveLength(2)
  })

  describe("finished imports", () => {
    const another = { ...completed, id: "imp_2" }
    const failed = anImport({ id: "imp_3", status: "FAILED", failureReason: "No pudimos leer el resumen." })

    it("collapse into one line once there are several, leaving active ones as cards", () => {
      renderCards([anImport({ id: "reading" }), completed, another])

      expect(screen.getAllByRole("listitem")).toHaveLength(2)
      expect(screen.getByText("Leyendo tu resumen…")).toBeInTheDocument()
      expect(screen.getByText("2 importaciones listas")).toBeInTheDocument()
      expect(screen.queryByText("Visa Galicia · cierre 28/11 · 23 gastos")).not.toBeInTheDocument()

      fireEvent.click(screen.getByRole("button", { name: "Ver" }))

      expect(screen.getAllByText("Visa Galicia · cierre 28/11 · 23 gastos")).toHaveLength(2)
      expect(screen.getByRole("button", { name: "Ocultar" })).toHaveAttribute("aria-expanded", "true")
    })

    it("say how many failed when collapsed", () => {
      renderCards([completed, failed])

      expect(screen.getByText("2 importaciones terminadas · 1 falló")).toBeInTheDocument()
      expect(screen.queryByText("No pudimos importar el resumen")).not.toBeInTheDocument()
    })

    it("stay a card when there is just one", () => {
      renderCards([anImport({ id: "reading" }), completed])

      expect(screen.getByText("Visa Galicia · cierre 28/11 · 23 gastos")).toBeInTheDocument()
      expect(screen.queryByRole("button", { name: "Ver" })).not.toBeInTheDocument()
    })
  })

  describe("totals check", () => {
    it("warns when the lines don't add up to the Statement, with the difference per Currency", () => {
      renderCards([
        {
          ...completed,
          totalsCheck: {
            status: "MISMATCH",
            currencies: [
              { currency: "ARS", declared: "61000.00", extracted: "60000.00", difference: "1000.00" },
              { currency: "USD", declared: "5.00", extracted: "4.99", difference: "0.01" },
            ],
          },
        },
      ])

      expect(screen.getByText("Lo que leímos no suma lo mismo que el resumen.")).toBeInTheDocument()
      expect(screen.getByText(/^Faltan \$\s?1\.000,00 y US\$\s?0,01\.$/)).toBeInTheDocument()
    })

    it("says what is left over when the lines add up to more", () => {
      renderCards([
        {
          ...completed,
          totalsCheck: {
            status: "MISMATCH",
            currencies: [
              { currency: "ARS", declared: "1000.00", extracted: "1500.00", difference: "-500.00" },
              { currency: "USD", declared: "5.00", extracted: "4.00", difference: "1.00" },
            ],
          },
        },
      ])

      expect(screen.getByText(/^Sobran \$\s?500,00\. Faltan US\$\s?1,00\.$/)).toBeInTheDocument()
    })

    it("says nothing when the totals match", () => {
      renderCards([completed])

      expect(screen.queryByText(/no suma lo mismo/)).not.toBeInTheDocument()
    })
  })

  describe("undo", () => {
    function openUndo() {
      fireEvent.click(screen.getByRole("button", { name: "Deshacer" }))
      return screen.getByRole("alertdialog", { name: "¿Deshacer esta importación?" })
    }

    it("asks for confirmation, saying what goes and what stays", async () => {
      const { onUndo } = renderCards([completed])

      const dialog = openUndo()

      expect(within(dialog).getByText(/Se borran los 23 gastos que cargó\. Las tarjetas quedan/)).toBeInTheDocument()
      fireEvent.click(within(dialog).getByRole("button", { name: "Sí, deshacer" }))
      await waitFor(() => expect(onUndo).toHaveBeenCalledWith("imp_1"))
    })

    it("says the Statement Payment goes too when one was recorded", () => {
      renderCards([{ ...completed, hasPayment: true }])

      const dialog = openUndo()

      expect(dialog).toHaveTextContent(
        "Se borran los 23 gastos que cargó. También se borra el pago que registraste. Las tarjetas quedan"
      )
    })

    it("does nothing when the User cancels", async () => {
      const { onUndo } = renderCards([completed])

      const dialog = openUndo()
      fireEvent.click(within(dialog).getByRole("button", { name: "Cancelar" }))

      await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument())
      expect(onUndo).not.toHaveBeenCalled()
    })

    it("keeps the dialog open with the reason when undoing fails", async () => {
      renderCards([completed], "No pudimos deshacer la importación. Probá otra vez.")

      const dialog = openUndo()
      fireEvent.click(within(dialog).getByRole("button", { name: "Sí, deshacer" }))

      expect(await within(dialog).findByRole("alert")).toHaveTextContent(
        "No pudimos deshacer la importación. Probá otra vez."
      )
    })

    it("isn't offered while the Statement is being read or after a failure", () => {
      renderCards([anImport({}), anImport({ id: "f", status: "FAILED", failureReason: "x" })])

      expect(screen.queryByRole("button", { name: "Deshacer" })).not.toBeInTheDocument()
    })
  })
})
