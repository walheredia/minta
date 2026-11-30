# Expense history pagination (Historial con carga progresiva)

Status: ready-for-agent

## Problem Statement

The Gastos screen loads every Expense of the Household in one request and renders them all. Statement imports now add dozens of Expenses per month, so the list keeps growing. Opening Gastos gets slower over time, and the page renders a long list nobody scrolls through.

The monthly totals and counts are computed in the browser from that full list. So they are only right because everything is loaded.

## Solution

The history ("Historial") shows the 25 most recent Expenses first and loads 25 more each time the User reaches the end of the list. Loading happens automatically when the end of the list comes into view, and there is also a "Ver más gastos" button.

The monthly totals per Currency, their counts, and the Household's total number of Expenses come from the server. They stay correct no matter how much of the list is loaded.

## User Stories

1. As a member of a Household, I want Gastos to open quickly even after months of imports, so that recording an Expense isn't slowed down by history.
2. As a member, I want to see my most recent Expenses first, as today, so that what I just recorded is in view.
3. As a member, I want more Expenses to load as I scroll down, so that I can browse older ones without pagination controls.
4. As a member using a keyboard or a screen reader, I want a "Ver más gastos" button at the end of the list, so that I can load more without relying on scroll.
5. As a member, I want to know when there are no more Expenses ("No hay más gastos"), so that I don't keep scrolling.
6. As a member, I want placeholders while more Expenses load, so that I know something is happening.
7. As a member, I want a failed load of more Expenses to tell me and offer "Reintentar", without losing what is already loaded, so that a network hiccup doesn't reset my place.
8. As a member, I want the monthly totals (ARS and USD, never combined) to be right even when only part of the history is loaded, so that I can trust the numbers (ADR 0002).
9. As a member, I want the history header to show how many Expenses the Household has in total, so that the count reflects reality rather than what is on screen.
10. As a member, I want an Expense I record to appear in its place when its date falls within what is loaded, so that the list stays in order.
11. As a member, I want an Expense I record with an older date than what is loaded to show up when I scroll to it, not out of order at the top, so that the list is never misleading.
12. As a member, I want editing an Expense's date to move it to its place, or out of view if it now falls before what is loaded, so that the order stays correct.
13. As a member, I want a deleted Expense to disappear immediately, so that the list reflects my action.
14. As a member, I want the list and totals to refresh from the top when a Statement import completes, so that dozens of new Expenses don't land half-loaded.
15. As a member, I want totals to update after I add, edit or delete an Expense, so that they never go stale.
16. As a member, I want scrolling through history to never show the same Expense twice or skip one, even if someone in my Household records Expenses meanwhile, so that the history is reliable.
17. As a member, I want the history to show only my Household's Expenses, never another Household's (ADR 0006).

## Implementation Decisions

**Listing API (cursor pagination)**
- `GET /api/expenses?limit=<n>&cursor=<opaque>` returns `{ items: Expense[], nextCursor: string | null }` instead of a bare array.
  - `limit` defaults to 25, with a maximum of 100.
  - `nextCursor` is null when no Expenses remain.
- Order: `occurredAt` descending, then `id` descending to break ties. The cursor encodes the last item's `(occurredAt, id)` and the next page starts strictly after it. Expenses inserted meanwhile never cause duplicates or skips in the pages that follow.
- The cursor is opaque to the client (e.g. base64url JSON). An invalid cursor is a 400.
- The existing `pendingReview=true` filter keeps working with the same paginated shape.
- Household scoping is unchanged.

**Monthly summary API**
- `GET /api/expenses/summary?month=YYYY-MM` returns `{ month, totalCount, currencies: { ARS: { total, count }, USD: { total, count } } }`.
  - `total` is a decimal string.
  - Currencies are never summed or converted (ADR 0002).
  - `totalCount` is the Household's total number of Expenses, all months included, for the history header.
- `month` defaults to the current month. Month boundaries follow the same rule the frontend uses today for "this month", so current totals don't shift.

**Frontend**
- The Gastos screen keeps the loaded pages in memory. The month-summary tiles and the header count read from the summary endpoint instead of computing over the list. The client-side totals helpers are removed if nothing else uses them.
- **Loading more.** An IntersectionObserver sentinel near the end of the list fetches the next page when it comes into view. Only one request runs at a time. A "Ver más gastos" button at the end does the same, and it is shown whenever `nextCursor` is not null. When `nextCursor` is null, a muted "No hay más gastos" line replaces it, shown only when more than one page was loaded or the list has at least 25 items.
- **Mutations** (after each one the summary is refetched):
  - **Create or edit.** If the Expense's `(occurredAt, id)` is at or after the oldest loaded item, or nothing is loaded yet, it is inserted or moved into order. If it is now older than the oldest loaded item and more pages exist, it is removed from view.
  - **Delete.** The Expense is removed.
- **Statement import completed.** When an import's status becomes COMPLETED or READY_FOR_REVIEW, reload the first page and the summary. The same applies after a review is saved or an import is undone.

## UI & UX Decisions

Screen: Gastos, history card. Patterns: DESIGN.md *Lists of records (gastos)*, *Money*, *States*.

- **Hierarchy:** unchanged. The summary tiles keep their place and look; only their data source changes. The header count reads "N gastos" with the Household total.
- **Load-more loading:** 3 skeleton rows matching the list rows, appended below the loaded items. The initial load keeps the existing skeleton.
- **Load-more error:** an inline row at the end with an icon, "No pudimos cargar más gastos." and a "Reintentar" button. Loaded items stay.
- **Button and end of list:**
  - "Ver más gastos" is a full-width ghost button at the bottom of the history card, at the shared compact size, with at least 40px touch height on mobile.
  - "No hay más gastos" is `text-xs text-muted-foreground`, centered.
- **Summary loading and error:** tiles show their existing skeleton while the summary loads. On error they show an inline retry, and the list still renders.
- **Responsive:** same at 390px and 1440px. The sentinel works with the page scroll, not an inner scroll container.

## Testing Decisions

- **What makes a good test:** it asserts observable behaviour (HTTP responses, rendered DOM after interactions), never internals.
- **Backend: HTTP boundary** (e2e against the real MySQL, extending the existing suites):
  - Pages of 25: the first page, then `nextCursor` until null.
  - No duplicates or skips when an Expense is created between page requests.
  - Ties on `occurredAt` are ordered by id.
  - An invalid cursor is a 400. `limit` is clamped.
  - The `pendingReview` filter works with pagination.
  - Household isolation.
  - The summary: totals and counts per Currency for the month, `totalCount`, never another Household's Expenses.
  - Existing e2e suites that read `GET /api/expenses` as an array are updated to `.items`.
- **Frontend: component tests** (Vitest + RTL, fetch mocked, IntersectionObserver stubbed):
  - The first page renders.
  - The sentinel triggers the next page.
  - The button loads more.
  - "No hay más gastos" shows.
  - Skeletons show while loading more.
  - An error shows a retry, which works and keeps the loaded items.
  - The tiles and the count come from the summary.
  - Create, edit and delete behave as described above.
  - An import completing reloads the list.
- The UI passes the ui-design visual loop at 390px and 1440px, light and dark.

## Out of Scope

- Month separators or headers within the history.
- Filters or search over history.
- Virtualized rendering. 25-item pages keep the DOM small enough for now.
- Changing what the summary tiles show.

## Further Notes

- This lands on the existing `feat/statement-import` branch (user decision), before its PR.
