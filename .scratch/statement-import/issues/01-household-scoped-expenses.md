# 01: Household-scoped Expenses

**What to build:** Every Expense belongs to the recording User's Household, and every member sees, edits and deletes it (ADR 0006). The monthly totals become Household totals. Each Expense says who recorded it, and the Gastos list shows that person in a discreet chip only when it isn't the viewer. This is prefactoring for Statement Import: today each Household has one member, so the visible change is limited to the API shape and the chip logic.

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [ ] Expense.householdId is required and backfilled from the recorder's membership; the visibility column and enum are dropped
- [ ] Listing, totals, editing and deleting are scoped to the requester's Household; another Household's Expense is a 404
- [ ] Expense responses include recordedBy { id, name }
- [ ] e2e with a two-member Household (seeded in the test): member B sees, edits and deletes member A's Expense; a third User in another Household cannot
- [ ] Gastos rows show the person chip only when the person differs from the viewer
- [ ] Follows DESIGN.md (Lists of records, Money); all states designed: loading, empty, error, success
- [ ] Passes the ui-design visual loop at 390px and 1440px, light and dark
