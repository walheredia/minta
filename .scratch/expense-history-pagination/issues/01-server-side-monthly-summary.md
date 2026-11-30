# 01: Monthly totals and count from the server

**What to build:** The Gastos summary tiles ("Gastado en pesos/dólares" with their monthly counts) and the history header's "N gastos" read from a new server-side monthly summary instead of computing over the loaded list. Each Currency is shown separately and never combined (ADR 0002). The header count is the Household's total number of Expenses. The tiles refresh after creating, editing or deleting an Expense, and after a Statement import completes, a review is saved, or an import is undone. The list itself still loads in full, so this ticket is verifiable on its own: the numbers stay the same, now computed by the server. See the spec's "Monthly summary API" and UI & UX sections.

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [ ] `GET /api/expenses/summary?month=YYYY-MM` returns `{ month, totalCount, currencies: { ARS: { total, count }, USD: { total, count } } }`. It is Household-scoped, `month` defaults to the current month, and month boundaries match today's "this month" rule.
- [ ] e2e: totals and counts per Currency for a month; `totalCount`; another Household's Expenses are never included; a 401 without a session.
- [ ] The tiles and the header count use the summary, with a skeleton while it loads and an inline retry on error (the list still renders). Client-side totals helpers are removed if unused.
- [ ] The summary is refetched after create, edit and delete, and after an import completes, a review is saved, or an import is undone.
- [ ] Component tests cover the above.
- [ ] Follows DESIGN.md (Money, States); all states designed: loading, empty, error, success
- [ ] Passes the ui-design visual loop at 390px and 1440px, light and dark
