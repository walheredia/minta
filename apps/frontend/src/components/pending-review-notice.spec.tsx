import { render, screen, waitFor } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { PendingReviewNotice } from "./pending-review-notice"

function jsonResponse(status: number, body: unknown) {
  return { ok: status >= 200 && status < 300, status, json: async () => body } as Response
}

describe("PendingReviewNotice", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", vi.fn())
  })

  it("says how many Expenses wait for review and links to the oldest import that has them", async () => {
    vi.mocked(fetch).mockResolvedValue(jsonResponse(200, { count: 4, statementImportId: "imp_old" }))

    render(<PendingReviewNotice refreshKey="a" />)

    const link = await screen.findByRole("link", { name: /tenés 4 gastos por revisar/i })
    expect(link).toHaveAttribute("href", "/gastos/importaciones/imp_old")
    expect(fetch).toHaveBeenCalledWith("/api/expenses/pending-review/count", undefined)
  })

  it("uses the singular for one Expense", async () => {
    vi.mocked(fetch).mockResolvedValue(jsonResponse(200, { count: 1, statementImportId: "imp_1" }))

    render(<PendingReviewNotice refreshKey="a" />)

    expect(await screen.findByRole("link", { name: /tenés 1 gasto por revisar/i })).toBeInTheDocument()
  })

  it("renders nothing when nothing is pending or the count can't be loaded", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(jsonResponse(200, { count: 0, statementImportId: null }))
    const { container, rerender } = render(<PendingReviewNotice refreshKey="a" />)
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(1))
    expect(container).toBeEmptyDOMElement()

    vi.mocked(fetch).mockResolvedValueOnce(jsonResponse(500, {}))
    rerender(<PendingReviewNotice refreshKey="b" />)
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2))
    expect(container).toBeEmptyDOMElement()
  })
})
