# 02: Paginated history with infinite scroll

**What to build:** The history shows the 25 most recent Expenses. It loads 25 more when the end of the list comes into view, or when the User presses "Ver más gastos", and shows "No hay más gastos" when nothing remains.

The listing API is cursor-paginated (`occurredAt` descending, then id), so Expenses recorded meanwhile never cause duplicates or skips.

While the list is partly loaded:
- **New or edited Expenses** land in their place when their date falls within what is loaded, and otherwise appear when the User scrolls to them.
- **Deleted Expenses** disappear immediately.
- **A completed Statement import** reloads the list from the first page.

See the spec's "Listing API", "Frontend" and UI & UX sections.

**Blocked by:** 01

**Status:** ready-for-agent

- [ ] `GET /api/expenses?limit&cursor` returns `{ items, nextCursor }`. `limit` defaults to 25 (max 100), the cursor is opaque, and an invalid cursor is a 400. The `pendingReview` filter keeps working with the same shape. It is Household-scoped.
- [ ] e2e: pages until `nextCursor` is null; no duplicates or skips when an Expense is created between pages; ties on `occurredAt` ordered by id; `limit` clamping; the invalid cursor; isolation. Existing e2e suites that read the list as an array are updated.
- [ ] An IntersectionObserver sentinel loads the next page (one request at a time). The "Ver más gastos" button does the same. "No hay más gastos" appears per the spec's rule.
- [ ] Load-more shows skeleton rows, and on error an inline "Reintentar" row that keeps loaded items.
- [ ] Create, edit and delete follow the spec's rules. An import completing (COMPLETED / READY_FOR_REVIEW), a review being saved, or an undo reloads the first page.
- [ ] Component tests cover the above with IntersectionObserver stubbed.
- [ ] Follows DESIGN.md (Lists of records, States); all states designed: loading, empty, error, success
- [ ] Passes the ui-design visual loop at 390px and 1440px, light and dark
