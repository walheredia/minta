# 04: Review and Merchant Rules

**What to build:** When Claude isn't sure about a line, its Expense is recorded with the best guess and marked "Por revisar". A review screen groups pending Expenses by Merchant: classify the group once, override single lines, and keep "Recordar para este comercio" (on by default) to create or update the Household's Merchant Rule. On later imports, Merchants with a rule arrive classified and not pending. A notice "Tenés N gastos por revisar" and a badge in the list bring the User back. Editing the category of an imported Expense in the list offers the same "Recordar" option. See the spec's UI & UX Decisions (Revisión de importación).

**Blocked by:** 02

**Status:** ready-for-agent

- [ ] Classification precedence: Merchant Rule (not pending) > confident guess (not pending) > unsure guess (Pending Review); imports with pending Expenses end in READY_FOR_REVIEW
- [ ] POST /api/statement-imports/:id/review with groups (category incl. NEW, remember, overrides); remember upserts the Household's Merchant Rule; reviewed Expenses stop being pending
- [ ] A second import of the same Merchant arrives classified by the rule and not pending
- [ ] GET /api/expenses?pendingReview=true, the pending count endpoint, and PATCH rememberForMerchant on imported Expenses
- [ ] Merchant Rules are invisible and unusable outside their Household (e2e with two Households)
- [ ] Review route with header (Card Account, dates, totals tiles, totals-check warning), "Nuevo en esta importación", groups with the category combobox, "Guardar revisión" and "Dejar para después"; pending notice and "Por revisar" badge on Gastos
- [ ] Component tests: group classify, override, remember toggle, save, pending notice and badge
- [ ] Follows DESIGN.md (Search-as-you-type, Lists of records, Money, States); all states designed: loading, empty, error, success
- [ ] Passes the ui-design visual loop at 390px and 1440px, light and dark
