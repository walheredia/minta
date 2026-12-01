# Monthly Commitments and Statement Payments

**Status:** ready-for-agent

## Problem Statement

On the Tarjetas screen, the User sees "Comprometido para los próximos resúmenes" as one ARS and one USD figure, and each Card Account shows "Próximo resumen · <month>". Both are anchored on the latest imported **Statement** of each Card Account, not on today: on December 1st a Card Account whose latest imported Statement closed in October still says "Próximo resumen · noviembre", although that Statement has already closed. The overall figure adds up next-Statement figures of different months, and it only counts installments, while what the User actually has to pay this month is the whole balance due of the Statement that closed last month.

The User wants to know, month by month, how much they have to pay on their cards, and to record what they actually paid, in pesos, in saved dollars, or both.

## Solution

The Tarjetas screen shows the **Commitment** for the current calendar month and the next two, as two bar charts (one ARS, one USD, never mixed). Each **Statement** counts in the month it is due. Per Card Account and month the figure is what was **paid** (once a **Statement Payment** is recorded), else what is **due** (the imported Statement's balance due), else the **floor** (the installments already known for a Statement not imported yet). Bars stack the three kinds in distinct tones.

"Ver detalle" unfolds a table with one row per Card Account and one column per month, from the current month to the last month with known installments.

Each Card Account's "Próximo resumen" block is replaced by a notice that appears only when a Statement has closed and has not been imported.

From "Últimos resúmenes" the User records a Statement Payment (ARS amount, USD amount, or both; full or partial; date), edits it or removes it. Each Statement shows "Pagado", "Pago parcial" or "Sin pagar".

## User Stories

1. As a User, I want to see what I have to pay on my cards this month, next month and the month after, so that I can plan my cash.
2. As a User, I want the months to follow today's date, so that the screen never talks about a month that is already over.
3. As a User, I want each Statement to count in the month it is due, so that "diciembre" means what I pay in December.
4. As a User, I want a Statement I already imported to count with its whole balance due, so that the current month shows what I really have to pay, not only installments.
5. As a User, I want months whose Statement I haven't imported to show the installments already committed, so that I know the minimum coming.
6. As a User, I want it to be clear that a future figure is a minimum, so that I don't mistake it for the final bill.
7. As a User, I want ARS and USD in separate charts, so that pesos and dollars are never added up.
8. As a User, I want the amounts written on the bars, so that I don't have to estimate them from bar heights.
9. As a User, I want to tell at a glance which part of a month is paid, due, or a minimum, so that I know where I stand.
10. As a User, I want the current month highlighted, so that I find it first.
11. As a User who only deals in pesos, I want no empty dollar chart, so that the screen isn't padded with zeros.
12. As a User, I want a "Ver detalle" action, so that I can see how each Card Account contributes to each month.
13. As a User, I want the detail to reach the last month with known installments, so that I see when my commitments end.
14. As a User, I want each detail cell to say whether it is paid, due or a minimum, so that I read each figure correctly.
15. As a User, I want a total row in the detail, so that it matches the charts.
16. As a User, I want the detail to scroll sideways on my phone, so that many months still fit.
17. As a User, I want to see when a Statement's declared "cuotas a vencer" and the Cuotas pendientes we know disagree, so that I can spot a missed installment.
18. As a User, I want a notice on a Card Account whose Statement has closed but I haven't imported, so that I remember to import it.
19. As a User, I want the stale "Próximo resumen · noviembre" text gone, so that the screen doesn't mislead me.
20. As a User, I want to record what I paid on a Statement, so that the month reflects reality.
21. As a User, I want to record a payment in pesos, in dollars, or both at once, so that paying with saved dollars is covered.
22. As a User, I want to say whether I paid it in full or partially, so that a Plan Z or a peso payment of a dollar balance isn't misjudged by the app.
23. As a User, I want the payment date to default to today, so that recording is quick.
24. As a User, I want to edit or remove a payment, so that I can fix a mistake.
25. As a User, I want each Statement in "Últimos resúmenes" to say "Pagado", "Pago parcial" or "Sin pagar", so that I know what's pending.
26. As a User, I want a paid Statement to count in its month with what I paid, in the currency I paid it in, so that the chart shows what really left my pocket.
27. As a User, I want the unpaid rest of a partial payment not to be projected, so that it isn't counted twice when the next Statement carries it.
28. As a User, I want a payment never to change my Gastos totals, so that spending isn't counted twice.
29. As a Household member, I want to see and edit payments recorded by other members, so that we share one picture.
30. As a User, I want a clear error when a payment can't be saved, so that I know to retry.

## Implementation Decisions

- **Today** is the current date in America/Argentina/Buenos_Aires, computed on the server. The window is the current calendar month and the next two.
- **Due month of a Statement**:
  - Imported Statement: the month of its due date.
  - Statement not imported yet: its closing month (the latest imported Statement's closing month plus N) shifted by the latest Statement's closing-to-due month gap (0 or 1).
  - "Cuotas a vencer" figures and Upcoming Installments' expected billing months are closing months and get the same shift.
- **Per Card Account, due month and Currency**, the kind and amount are:
  - **paid**: the Statement has a Statement Payment. The amount is that payment's amount in that Currency (absent if the payment has none in it). No printed balance is shown.
  - **due**: the Statement is imported and unpaid. The amount is its declared balance due in that Currency. When the Statement doesn't print one, use the extracted period charges plus the previous balance minus payments. If even that can't be derived, fall back to floor.
  - **floor**: no imported Statement for that month. Use the latest Statement's declared "cuotas a vencer" figure for that closing month, else the sum of PENDING Upcoming Installments expected then. An entry with `includesLaterMonths` is never used. When both the declared and the installment sources exist, both are returned so the detail can note a mismatch.
  - Never summed across Currencies (ADR 0002).
- **Unimported Statement notice**: a Card Account's next Statement is estimated to close one month after its latest imported closing date. When today is past that estimate, the account reports the closing month it is missing.
- **Overview API** (`GET /api/card-accounts`): the per-account `nextStatement` and the overall `commitment` are replaced.
  - A Household-level commitment with the current month and, per month (current month through the last month with any known figure), per Currency, the paid, due and floor subtotals.
  - Per Card Account: its cells for those months (kind, amount, declared/installment figures for floor, the Statement it refers to when imported) and the missing-closing-month notice, if any.
  - Each recent Statement gains its due date (already there), its Statement Payment (or none) and its payment status.
- **Statement Payment** (new, ADR 0009):
  - One per Statement (a completed, not-undone Statement Import).
  - ARS amount and USD amount, each optional with at least one present; both positive with at most 2 decimals.
  - Kind FULL or PARTIAL; paid-on date, not in the future; recorded by a User.
  - Record or replace with a PUT and remove with a DELETE on the Statement's payment resource. Both are scoped to the Household: another Household's Statement is a 404.
  - Undoing a Statement Import removes its Statement Payment; the undo dialog says so when one exists.
  - Never an Expense; Gastos totals don't change.
- **Schema**: a new statement-payment table keyed one-to-one to the Statement Import, with the two nullable decimal amounts, the kind enum, the paid-on date, the recording User and timestamps.
- **Glossary**: Commitment and Statement Payment are defined in GLOSSARY.md; Upcoming Installment points to Commitment.

## UI & UX Decisions

- **Screen**: Tarjetas. The page header stays; the commitment section replaces the two stat tiles at the top.
- **Pattern**: Money, plus a new **Commitment bars** pattern added to DESIGN.md:
  - Per Currency, a compact vertical bar chart with three bars (current month and the next two). The month name sits under each bar and the formatted total above it (`tabular-nums`).
  - Stacked tones: paid, due, floor, from semantic chart tokens. A legend with text ("Pagado", "A pagar", "Mínimo") plus a screen-reader text alternative per bar, so kind is never told by color alone.
  - The current month is emphasized (semibold label).
  - Built with plain markup and tokens; no chart library.
- **Hierarchy**: first the current month's figure in each Currency; then the following months; then "Ver detalle". A one-line muted note: "Lo mínimo es lo que ya está en cuotas; las compras nuevas se suman."
- **Responsive**:
  - The two charts sit side by side from `sm` and stack below it.
  - A Currency with no figure in any month of the window gets no chart, and the other spans the width.
  - The detail table scrolls horizontally inside its card at 390px with the account column sticky; no page-level horizontal scroll.
- **Detail**:
  - A "Ver detalle" / "Ocultar detalle" disclosure (`aria-expanded`) under the charts.
  - Table rows: Card Account display name, then a total row. Columns: months. Each cell shows ARS and USD lines as present, each with a kind label ("pagado", "a pagar", "mínimo"), or "—" when empty.
  - The declared-vs-installments mismatch shows as an info note under the table naming the account and month.
- **Card Account card**:
  - The "Próximo resumen" block is removed.
  - When a Statement is missing, an inline notice with an icon: "Ya cerró el resumen de noviembre. Importalo para ver lo que tenés que pagar." with a link to Gastos.
- **Últimos resúmenes**:
  - Each row shows closing date, due date and a status ("Pagado", "Pago parcial", "Sin pagar") with an icon or text, never color alone.
  - A compact "Registrar pago" action (or "Editar pago" when one exists) unfolds an inline form in the row: "Pagaste en pesos" and "Pagaste en dólares" amount fields, a "Pago total" / "Pago parcial" choice, the date (default today), and "Guardar pago" / "Cancelar". Editing offers "Borrar pago".
  - Validation errors are inline (`role="alert"`, field `aria-invalid`).
- **States**:
  - Loading: skeletons shaped like the two charts and the cards.
  - Empty (no Card Accounts): the existing empty state.
  - No figures in the window: a muted line "No tenés nada comprometido para estos meses." instead of the charts.
  - Error: the existing LoadError.
  - Payment save failure: inline error in the form, which stays open.
  - Success: the form closes and the status and charts update in place.
- **Edge content**: 9-digit ARS amounts fit above bars at 390px (compact formatting is not used; the bar area shrinks first); long account names truncate in the detail's sticky column.

## Testing Decisions

- Good tests exercise external behaviour only: the HTTP contract on the backend, and what the User sees and does on the frontend. No assertions on internal helpers.
- **Backend**: the existing Card Accounts end-to-end suite, with the system date frozen.
  - Window anchored on today.
  - Due-month shift for imported and future Statements, including a same-month closing/due account.
  - Due from the printed balance and from the derived fallback.
  - Floor from declared figures and from installments.
  - `includesLaterMonths` ignored.
  - Missing-Statement notice.
  - Statement Payment PUT/DELETE: validation, Household scoping, paid replacing due, Currency of the payment, the partial rest not projected, Gastos totals unchanged, and removal on undoing the import.
- **Frontend**: the existing CardsOverview component suite with mocked API.
  - Charts per Currency with kind labels.
  - Hidden empty-Currency chart.
  - Detail disclosure and total row.
  - Mismatch note.
  - Missing-Statement notice.
  - Recording, editing and removing a payment, and its failure state.
- The pure commitment module gets no tests of its own; the end-to-end suite covers it.

## Out of Scope

- Naranja X "Plan Z" and any refinancing of part of a balance.
- Matching a Statement Payment against the next Statement's "SU PAGO" line.
- Minimum payment ("pago mínimo") and interest projections.
- Converting USD to ARS for the Commitment (ADR 0002).
- More than one payment per Statement.

## Further Notes

- ADR 0007 still says Upcoming Installments "give the commitment for the next Statement"; ADRs are not edited, and GLOSSARY.md is now the source of truth for Commitment.
- Floor figures are a minimum; the UI must not present them as the bill.
