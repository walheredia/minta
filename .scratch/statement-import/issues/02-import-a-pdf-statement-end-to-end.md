# 02: Import a PDF Statement end to end

**What to build:** The tracer bullet. A User clicks "Importar resumen" on Gastos and picks one PDF Statement. Minta reads it in the background with Claude and records the Expenses. A status card above the list shows "Leyendo tu resumen…", then the summary ("Visa Galicia · cierre 28/11 · 23 gastos") or a failure in plain words. Unknown Card Accounts, Cards and Cardholders are created and announced. Every Expense carries its Cardholder and an automatic Detail. See the spec's Implementation Decisions (Statement Extractor, Merchant normalization, Import pipeline steps 5–8 without installments and review) and UI & UX Decisions (Gastos: importing).

**Blocked by:** 01

**Status:** ready-for-agent

- [ ] Statement Extractor interface with the production Claude adapter (official TypeScript SDK, claude-opus-5-5, structured output, streaming, explicit effort, refusal fallbacks, cached category catalog, key from server config) and an e2e fake keyed by fixture file
- [ ] POST /api/statement-imports (one PDF), GET /api/statement-imports?active=true and GET /api/statement-imports/:id; processing runs in the background with PROCESSING → COMPLETED / FAILED
- [ ] Card Accounts, Cards and Cardholders are upserted within the Household; a unified Statement with two Cards yields one Card Account with two Cards; new ones are listed in the import result
- [ ] Purchases, taxes, interest and fees become Expenses (USD lines in USD); payments are ignored; refunds are listed in the result but not recorded; "Impuestos y percepciones" added to the System Category catalog
- [ ] Each Expense gets its Cardholder (line's Card, else the primary Cardholder), merchant key and name, statementImportId, the purchase date, and the Detail "{Merchant}"; classified with Claude's chosen existing category
- [ ] "Not a card Statement" fails the import with a clear reason
- [ ] Merchant normalization pure module with table-driven unit tests (gateway prefixes, bare gateway → no key, reference numbers)
- [ ] Unit test of the adapter's request building (document block, schema, cached catalog) without network calls
- [ ] The first-import note says the Statement is read by Claude (Anthropic) and the file isn't kept
- [ ] e2e at the HTTP seam with the fake extractor covering the above
- [ ] Follows DESIGN.md (App shell, Lists of records, Money, Voice & copy; new Async job status card pattern added to DESIGN.md); all states designed: loading, empty, error, success
- [ ] Passes the ui-design visual loop at 390px and 1440px, light and dark
