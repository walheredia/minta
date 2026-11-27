# 05: Installments and Upcoming Installments

**What to build:** Installment lines become one Expense per installment, dated as ADR 0007 says (purchase date for 1/n, closing date for later ones) with the Detail "{Merchant} · cuota n/m". The installments still to come become Upcoming Installments (not Expenses), corrected by the Statement's "cuotas a vencer" section when present. When the next Statement is imported, its installment consumes the matching Upcoming Installment instead of duplicating, and those that didn't show up become "No apareció". The import result lists the Upcoming Installments created.

**Blocked by:** 02

**Status:** ready-for-agent

- [ ] Installment lines create one Expense each with the ADR 0007 dates and the "cuota n/m" Detail
- [ ] Upcoming Installments are created for remaining installments (not counted in totals), without duplicates, in the line's Currency
- [ ] Next Statement's installment matching (Card Account, merchant key, purchase date, count, number) consumes the Upcoming Installment; first seen mid-plan creates only later ones
- [ ] PENDING Upcoming Installments expected on or before the imported closing month that didn't appear become MISSING
- [ ] Undoing an import restores the Upcoming Installments it consumed and deletes those it created
- [ ] e2e at the HTTP seam with two consecutive fixture Statements
