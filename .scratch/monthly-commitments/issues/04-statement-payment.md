# 04: Statement Payment

**What to build:** From "Últimos resúmenes" on a Card Account, the User records a Statement Payment: an ARS amount, a USD amount or both (at least one, positive), "Pago total" or "Pago parcial", and the date (default today, never future). They can edit or remove it, and any Household member can do so. Each Statement row shows "Pagado", "Pago parcial" or "Sin pagar". Once paid, the Statement counts in its due month with what was paid, in the Currency it was paid in, instead of its balance due. The rest of a partial payment is not projected. Charts and detail gain the "pagado" tone. A payment never changes Gastos totals. Undoing the Statement Import removes its payment, and the undo dialog says so. See spec: `.scratch/monthly-commitments/spec.md` and ADR 0009.

**Blocked by:** 01, 02

**Status:** ready-for-agent

- [ ] New statement-payment table, one-to-one with a completed, not-undone Statement Import (migration included)
- [ ] PUT records or replaces and DELETE removes the payment; validation errors are 400; another Household's Statement is 404
- [ ] Overview: recent Statements carry their payment and status; paid replaces due in commitments, per Currency of the payment
- [ ] Gastos totals are unchanged by recording a payment
- [ ] Undoing the import removes the payment; the undo dialog mentions it when one exists
- [ ] Inline form in the Statement row with labelled fields, inline `role="alert"` errors; a failed save keeps the form open
- [ ] Card Accounts e2e and CardsOverview component suites cover recording, editing, removing, failure and the commitment effect
- [ ] Follows DESIGN.md (Money, Commitment bars); all states designed: loading, empty, error, success
- [ ] Passes the ui-design visual loop at 390px and 1440px, light and dark
