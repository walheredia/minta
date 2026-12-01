# 03: Unimported Statement notice

**What to build:** Each Card Account card loses its "Próximo resumen · <mes>" block. In its place, only when the account's next Statement should already have closed (today is past its latest imported closing date plus one month) and hasn't been imported, a notice with an icon reads "Ya cerró el resumen de <mes>. Importalo para ver lo que tenés que pagar." with a link to Gastos. See spec: `.scratch/monthly-commitments/spec.md`.

**Blocked by:** 02

**Status:** ready-for-agent

- [ ] The overview API reports, per Card Account, the closing month of a missing Statement, or none
- [ ] The "Próximo resumen" block and its mismatch note are gone from the card (the note lives in the detail, ticket 02)
- [ ] The notice disappears once that Statement is imported
- [ ] Card Accounts e2e (frozen system date) and CardsOverview component suites cover it
- [ ] Follows DESIGN.md (Money, Commitment bars); all states designed: loading, empty, error, success
- [ ] Passes the ui-design visual loop at 390px and 1440px, light and dark
