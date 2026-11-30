# 05: Installments and Upcoming Installments

**What to build:** Installment lines become one Expense per installment, dated as ADR 0007 says (purchase date for 1/n, closing date for later ones) with the Detail "{Merchant} · cuota n/m". The installments still to come become Upcoming Installments (not Expenses), and the Statement's per-month "cuotas a vencer" figures are stored (they are aggregates, never per purchase). When the next Statement is imported, its installment consumes the matching Upcoming Installment instead of duplicating, and those that didn't show up become "No apareció". The import result lists the Upcoming Installments created.

**Blocked by:** 02

**Status:** done

- [x] Installment lines create one Expense each with the ADR 0007 dates and the "cuota n/m" Detail
- [x] Upcoming Installments are created for remaining installments (not counted in totals), without duplicates, in the line's Currency
- [x] The Statement's per-month "cuotas a vencer" figures (month, Currency, amount) are stored with the import
- [x] Next Statement's installment matching (Card Account, merchant key, purchase date, count, number) consumes the Upcoming Installment; first seen mid-plan creates only later ones
- [x] PENDING Upcoming Installments expected on or before the imported closing month that didn't appear become MISSING
- [x] Undoing an import restores the Upcoming Installments it consumed and deletes those it created
- [x] e2e at the HTTP seam with two consecutive fixture Statements

**Notes from implementation:**

- A billed Upcoming Installment becomes `BILLED` (new status) and keeps `consumedByStatementImportId`. `markedMissingByStatementImportId` records which import flagged one as MISSING, so undo can restore it. A MISSING one that shows up late is still consumed.
- Undo is `undoInstallments(tx, importId)` in `apps/backend/src/statement-imports/pipeline/installments-step.ts`. Ticket 03's `DELETE /api/statement-imports/:id` must call it inside its transaction. The undo e2e drives that hook directly until the endpoint exists.
- `GET /api/upcoming-installments` lists the Household's PENDING and MISSING ones (for ticket 06).
- An installment line without a purchase date still becomes its Expense, but can't be reconciled or create later installments.
