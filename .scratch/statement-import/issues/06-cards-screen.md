# 06: Tarjetas screen

**What to build:** A new "Tarjetas" nav item and screen. It shows what's committed for the next Statements (ARS and USD tiles), then each Card Account with alias (editable), issuer, Cards (network, ••last four, Cardholder, "adicional"), next-Statement commitment, recent Statements and collapsible Cuotas pendientes (with "No apareció" flagged and "Descartar"). A Cardholders section lets the User rename them and link one to a User of the Household. Empty state points to Gastos. See the spec's UI & UX Decisions (Tarjetas).

**Blocked by:** 05

**Status:** ready-for-agent

- [ ] GET /api/card-accounts with Cards, Cardholders, recent Statements and commitment per Currency (per account and overall), Household-scoped
- [ ] PATCH alias, PATCH Cardholder name and userId (only Users of the same Household); dismiss an Upcoming Installment
- [ ] Commitment per Currency = the latest Statement's declared "cuotas a vencer" figure for the next month; when none is declared, the sum of PENDING Upcoming Installments expected that month; when both exist and differ, the screen notes it; never summed across currencies
- [ ] Another Household's Card Account or Cardholder is a 404
- [ ] Component tests: commitment tiles, alias edit, dismissal, empty state
- [ ] Follows DESIGN.md (App shell, Money (stat tiles), Lists of records); all states designed: loading, empty, error, success
- [ ] Passes the ui-design visual loop at 390px and 1440px, light and dark
