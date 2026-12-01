# 01: Monthly Commitments by due month (charts)

**What to build:** On Tarjetas, the two "Comprometido para los próximos resúmenes" stat tiles become two bar charts (ARS and USD, never mixed) for the current calendar month and the next two, anchored on today (America/Argentina/Buenos_Aires). Each Statement counts in the month it is due. Per Card Account and month, an imported Statement contributes its balance due ("a pagar"), and a Statement not imported yet contributes its floor ("mínimo": the declared "cuotas a vencer" for that closing month, else the PENDING Cuotas pendientes). Bars stack due and floor in distinct tones, with a text legend, amounts above each bar, the current month emphasized, and the note that new purchases add to the minimum. Statement Payments come later (ticket 04). See spec: `.scratch/monthly-commitments/spec.md`.

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [ ] `GET /api/card-accounts` returns the Household commitment per month and Currency (due and floor subtotals) for the window, replacing the overall `commitment`; per Card Account cells carry kind, amount and the Statement they refer to
- [ ] Imported Statements count in their due date's month; future ones in their estimated closing month shifted by the latest Statement's closing-to-due month gap (covers a same-month closing/due account)
- [ ] Due uses the printed balance due, else the derived one (period charges + previous balance − payments), else falls back to floor
- [ ] Floor never uses a "cuotas a vencer" entry that groups later months
- [ ] A Currency with no figure in the window gets no chart; no figures at all shows "No tenés nada comprometido para estos meses."
- [ ] The new Commitment bars pattern is recorded in DESIGN.md
- [ ] Card Accounts e2e suite (frozen system date) and CardsOverview component suite cover the behaviour above
- [ ] Follows DESIGN.md (Money, Commitment bars); all states designed: loading, empty, error, success
- [ ] Passes the ui-design visual loop at 390px and 1440px, light and dark
