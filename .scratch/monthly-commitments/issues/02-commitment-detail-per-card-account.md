# 02: Commitment detail per Card Account

**What to build:** Under the charts, a "Ver detalle" / "Ocultar detalle" disclosure unfolds a table with one row per Card Account plus a total row, and one column per month from the current month to the last month with any known figure. Each cell shows its ARS and USD figures with their kind ("a pagar", "mínimo"), or "—". The note that a Statement's declared "cuotas a vencer" and the known Cuotas pendientes differ moves here, naming the account and month. At 390px the table scrolls sideways inside its card with the account column sticky. See spec: `.scratch/monthly-commitments/spec.md`.

**Blocked by:** 01

**Status:** ready-for-agent

- [ ] The overview API covers months beyond the chart window, up to the last known figure, per Card Account
- [ ] The total row matches the charts for the months they share
- [ ] The mismatch note shows when declared and installment figures disagree
- [ ] No page-level horizontal scroll at 390px; long account names truncate
- [ ] Card Accounts e2e and CardsOverview component suites cover it
- [ ] Follows DESIGN.md (Money, Commitment bars); all states designed: loading, empty, error, success
- [ ] Passes the ui-design visual loop at 390px and 1440px, light and dark
