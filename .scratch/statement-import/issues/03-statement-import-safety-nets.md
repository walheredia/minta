# 03: Safety nets: duplicate Statements, totals check and undo

**What to build:** Importing the same Statement twice is refused with "Este resumen ya lo importaste el 03/12…", detected by file hash before calling Claude and by Card Account + closing date after extraction. When the extracted lines don't add up to the Statement's declared total, the import result warns with the difference per Currency. A whole import can be undone: its Expenses and lines are deleted, Card Accounts and learned rules stay, and that Statement can be imported again.

**Blocked by:** 02

**Status:** ready-for-agent

- [ ] Same file hash in the Household is rejected before any extractor call
- [ ] Same (Card Account, closing date) as a live import fails with a message naming the earlier import; an undone import does not block re-importing
- [ ] Declared vs. extracted totals per Currency are stored and the mismatch shows in the status card and result
- [ ] DELETE /api/statement-imports/:id undoes the import (Expenses, Statement Lines) and keeps Card Accounts, Cardholders and Merchant Rules; destructive action confirmed in a dialog
- [ ] e2e at the HTTP seam covering each case
- [ ] Follows DESIGN.md (Async job status card, States); all states designed: loading, empty, error, success
- [ ] Passes the ui-design visual loop at 390px and 1440px, light and dark
