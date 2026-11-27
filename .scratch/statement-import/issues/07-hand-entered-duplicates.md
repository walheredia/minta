# 07: Possible duplicates of hand-entered Expenses

**What to build:** When an imported Expense has the same amount and Currency as a hand-entered Expense of the Household dated within ±3 days, the review screen shows the pair side by side under "Posibles duplicados" with "Quedarme con el importado" (deletes the hand-entered one) and "Son distintos".

**Blocked by:** 04

**Status:** ready-for-agent

- [ ] Candidates computed during import and returned with the import result; their presence keeps the import READY_FOR_REVIEW
- [ ] Review payload resolves duplicates with keep IMPORTED (hand-entered Expense deleted) or BOTH
- [ ] e2e at the HTTP seam; component test of the duplicates section
- [ ] Follows DESIGN.md (Lists of records, States); all states designed: loading, empty, error, success
- [ ] Passes the ui-design visual loop at 390px and 1440px, light and dark
