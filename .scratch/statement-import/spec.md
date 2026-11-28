# Statement Import (Importación de resúmenes de tarjeta)

Status: ready-for-agent

## Problem Statement

Recording every card purchase by hand is the main reason a Household stops using Minta. All that information already exists, line by line, in the monthly credit card **Statement**. Today the User has to retype it, decide the category of each purchase every time, and keep track of installments in their head.

On top of that, the Household needs to see the spending of members who don't use Minta (e.g. a spouse's card). They also want to know how much is already committed for next month's card bills, and to avoid ending up with the same purchase twice: from a repeated import, from an installment showing up again, or from a purchase also entered by hand.

## Solution

A User drops one or more Statement files (PDF, or screenshots of a Statement) anywhere on the Gastos screen, or picks them with an "Importar resumen" button. Minta sends each Statement to Claude, which extracts every **Statement Line**. Minta then records the Expenses: purchases, installments, taxes, interest and fees, in their real Currency.

Each Expense is classified in this order:
1. A **Merchant Rule** the Household already taught Minta.
2. Claude's best guess.
3. When Claude isn't sure, Claude's best guess with the Expense marked **Pending Review**.

The User then reviews those, grouped by **Merchant**. Every decision can be remembered as a Merchant Rule, so the next Statement needs less review.

Minta also takes care of the rest:
- It creates **Card Accounts**, **Cards** and **Cardholders** on the fly, so a spouse's card is imported like any other.
- It turns future installments into **Upcoming Installments**. These show next month's commitment and are reconciled when the next Statement arrives.
- It refuses to import the same Statement twice.
- It flags likely duplicates of hand-entered Expenses.
- It checks that what it extracted adds up to the Statement's total.

Everything recorded belongs to the Household: every member sees and can edit it.

## User Stories

### Importing
1. As a User, I want to drop a card Statement PDF anywhere on the Gastos screen, so that importing feels as easy as attaching a file.
2. As a User, I want an "Importar resumen" button that opens a file picker, so that I can import without drag and drop (e.g. on my phone).
3. As a User, I want to import several Statements at once, so that I can catch up on all my cards in one go.
4. As a User, I want screenshots of one Statement, dropped together, to be read as that single Statement, so that I can import a Statement I only have as photos.
5. As a User, I want photos from my iPhone (HEIC) to work, so that I don't have to convert them myself.
6. As a User, I want to be told before uploading that the Statement is sent to Anthropic for processing and that the file isn't kept, so that I can decide knowingly.
7. As a User, I want to be asked for the password of a protected PDF, so that I can import the Statements my bank sends encrypted.
8. As a User, I want the password not to be stored, so that my bank's PDF password isn't kept anywhere.
9. As a User, I want to keep using the Gastos screen while a Statement is being read, so that a slow import doesn't block me.
10. As a User, I want to see the progress of each import (reading, ready to review, done, failed), so that I know what's going on.
11. As a User, I want to leave and come back later to an import in progress, so that I don't have to wait on the page.
12. As a User, I want a clear message when an import fails, with a way to retry, so that a hiccup doesn't lose my work.
13. As a User, I want a clear message when the file isn't a card Statement, so that I understand why nothing was imported.

### What gets recorded
14. As a User, I want every purchase, tax, interest charge and fee on the Statement recorded as an Expense, so that my monthly spending is complete.
15. As a User, I want card payments ("SU PAGO") ignored, so that paying the card doesn't count as spending.
16. As a User, I want refunds and credits listed in the import result but not recorded, so that I know about them without distorting totals.
17. As a User, I want USD lines recorded as USD Expenses, so that dollars and pesos stay separate (ADR 0002).
18. As a User, I want each installment recorded as its own Expense in the month it's billed, so that my monthly totals match what my card charged (ADR 0007).
19. As a User, I want each imported Expense to say who spent it (the Cardholder), so that I can tell my spending from my spouse's.
20. As a User, I want an automatic Detail like "Zapatería Luis · cuota 2/3", so that I recognize each Expense without opening the Statement.

### Classification and review
21. As a User, I want imported Expenses classified automatically, so that I don't classify every line by hand.
22. As a User, I want Merchants my Household already classified to be classified the same way without asking, so that each Statement needs less work than the last.
23. As a User, I want Expenses Minta isn't sure about to be recorded anyway, with a best-guess category and marked "Por revisar", so that nothing is lost while I review.
24. As a User, I want to review pending Expenses grouped by Merchant, so that I classify "MERCADOLIBRE · 3 movimientos" once.
25. As a User, I want to override the category of one line within a group, so that a Merchant where I buy different things can still be classified correctly.
26. As a User, I want a "Recordar para este comercio" option, on by default, so that my decisions teach Minta.
27. As a User, I want to turn that option off for Merchants where I buy anything (a supermarket, MercadoLibre), so that one purchase doesn't decide the next.
28. As a User, I want to create a new category while reviewing, so that I'm not limited to the existing ones.
29. As a User, I want to leave some Expenses for later, and see a "Tenés N gastos por revisar" notice that takes me back, so that review doesn't have to happen in one sitting.
30. As a User, I want pending Expenses marked in the Gastos list, so that I can spot them.
31. As a User, I want changing the category of an imported Expense later to offer to update its Merchant Rule, so that I can fix a rule that classifies wrongly.

### Duplicates and safety nets
32. As a User, I want Minta to refuse to import the same Statement twice, telling me when I imported it, so that a mistake doesn't duplicate a whole month.
33. As a User, I want Expenses I had entered by hand, with the same amount and Currency within 3 days, to be flagged as possible duplicates during review, so that I can keep only one.
34. As a User, I want to be warned when the extracted lines don't add up to the Statement's total, with the difference, so that I notice a missing line.
35. As a User, I want to undo a whole import, so that I can fix a bad extraction by importing again. My learned Merchant Rules stay.

### Cards, cardholders and installments
36. As a User, I want a new Card Account, Card or Cardholder on a Statement to be created automatically and announced in the import result, so that adding a new card needs no setup.
37. As a User, I want Naranja X's unified Statement with two cards to be one Card Account with two Cards, so that the model matches reality.
38. As a User, I want to import my spouse's Statement even though she has no Minta account, so that the Household's spending is complete.
39. As a User, I want future installments tracked as "Cuotas pendientes" without counting as spending, so that I know what's coming without inflating this month.
40. As a User, I want the next Statement's installment to replace its Cuota pendiente instead of duplicating it, so that importing month after month stays correct.
41. As a User, I want a Cuota pendiente that didn't appear on its Statement flagged as "No apareció", so that I can dismiss cancelled purchases.
42. As a User, I want a "Tarjetas" screen with each Card Account, its Cards and Cardholders, its recent Statements and what's committed for its next Statement (ARS and USD separately), so that I know what's coming.
43. As a User, I want to give a Card Account an alias ("Visa Galicia de Ana") and correct a Cardholder's name, so that the screen reads naturally.
44. As a User, I want to link a Cardholder to a User of my Household, so that when my spouse joins, her past card spending is already hers.

### Household
45. As a member of a Household, I want to see and edit every Expense of my Household, so that we manage our money together (ADR 0006).
46. As a member of a Household, I want the monthly totals to be the Household's totals, so that they reflect our real spending.
47. As a member of a Household, I want Expenses spent by someone else to show that person's name, so that I know whose they are.
48. As a member of a Household, I want my Household's Card Accounts, Cardholders and Merchant Rules never visible to other Households, so that our data stays private.

### Limits
49. As a User, I want to know how many imports my Household has left this month (10 PDFs, 50 images), so that I'm not surprised by the limit.
50. As a User, I want imports that failed on Minta's side not to count against the limit, so that errors don't cost me quota.

## Implementation Decisions

Governing decisions: ADR 0002 (real Currency, no conversion), ADR 0004 (System and Household categories), ADR 0005 (one Household per User), ADR 0006 (every Expense belongs to the Household), ADR 0007 (installments), ADR 0008 (extraction with Claude).

**Household-scoped Expenses** (ADR 0006)
- `Expense.householdId` becomes required. A migration backfills it from the recorder's Household membership. The `visibility` column and enum are dropped. `userId` stays as "recorded by".
- Expense listing, totals, editing and deleting are scoped to the requesting User's Household. An Expense of another Household is a 404.
- The Expense response gains:
  - `recordedBy { id, name }`
  - `cardholder { id, name } | null`
  - `pendingReview`
  - `statementImportId | null`
  - `merchant { key, name } | null`
  - `installment { number, count } | null`

**New domain data** (MySQL via Prisma). All Household-scoped data carries `householdId`.
- **Cardholder:** householdId, name, optional userId (unique per Household when set).
- **CardAccount:** householdId, issuer, account number suffix (nullable: e.g. Naranja X shows none), primary Cardholder, optional alias. Identity is (householdId, issuer, account suffix), falling back to (householdId, issuer, primary Cardholder) when there is no account number.
- **Card:** cardAccountId, label (the Statement's name for it, e.g. "Visa Gold", "NX Visa"), last four (nullable: many Statements omit it), cardholderId. Unique on (cardAccountId, label, last four).
- **StatementImport:**
  - Ownership: householdId, startedByUserId.
  - Source: kind (PDF | IMAGES), imageCount, fileHash.
  - Processing: status (PROCESSING | NEEDS_PASSWORD | READY_FOR_REVIEW | COMPLETED | FAILED), failure reason, whether the failure counts against quota.
  - Statement (set once extracted): cardAccountId, closingDate, dueDate, declared period charges per Currency, extracted totals per Currency, and the declared per-month "cuotas a vencer" figures (month, Currency, amount).
  - Timestamps.
  - Uniqueness: on (cardAccountId, closingDate) for imports that are not FAILED or undone. fileHash is also checked per Household before calling the API.
- **StatementLine:** statementImportId, cardId (nullable), kind (PURCHASE | INSTALLMENT | TAX | INTEREST | FEE | PAYMENT | REFUND | ADJUSTMENT), raw merchant text, merchantKey, date, amount, Currency, installment number/count (nullable), expenseId (nullable; set for kinds that become Expenses).
- **UpcomingInstallment:**
  - Identity: householdId, cardAccountId, merchantKey, merchant display name, purchaseDate, number, count.
  - Amount: amount, Currency.
  - Expected billing month (derived from the source Statement's closing month plus the installments still to go).
  - Status: PENDING | MISSING | DISMISSED | BILLED, plus the source statementImportId. BILLED marks one a later Statement consumed, so the billing history survives (and undo can restore it). MISSING ones can still be reconciled when a later Statement bills them after all.
- **MerchantRule:** householdId, merchantKey, systemCategoryId or householdCategoryId (exactly one, same CHECK pattern as Expense), updatedByUserId. Unique on (householdId, merchantKey).
- **System Category catalog:** gains "Impuestos y percepciones". It is applied by the existing idempotent sync.

**Statement Extractor** (the only new seam)
- An interface takes the file(s) (decrypted PDF bytes, or images) plus the Household's category catalog. It returns a typed extraction:
  - **Statement:** issuer, account suffix, closing and due dates, declared totals per Currency.
  - **Cards:** network, last four, cardholder name, additional or not.
  - **Lines:** card last four if present, date, raw merchant, humanized merchant name, amount, Currency, kind, installment number/count.
  - **Line classification:** the chosen existing category id and source, plus a `confident` flag.
  - **"Cuotas a vencer" section:** the per-month aggregate figures (month, Currency, amount), when the Statement lists them. Statements never break them down per purchase.
  - **Not a Statement:** a flag for when the file isn't a card Statement.
  - **Mixed screenshots:** a flag for when the images belong to different Statements.
- **Production adapter:** Claude via the official TypeScript SDK (`@anthropic-ai/sdk`).
  - Model and output: model `claude-opus-5-5`, structured output (`output_config.format`) with the schema above, and streaming with the final message.
  - Request settings: explicit `effort`, and refusal handling (server-side `fallbacks: "default"`).
  - Content: PDF as a `document` block, images as `image` blocks.
  - Caching: the category catalog goes in a cached system prefix.
  - Key: the API key comes from server configuration, never from the client.
- Claude may only pick **existing** categories. When nothing fits it picks "Otros" and sets `confident: false`. New categories are created only by a User during review.
- **e2e fake:** returns hand-written extractions keyed by fixture file. No network calls.

**Merchant normalization** (pure module, unit-tested)
- `merchantKey` comes from the raw merchant text: upper-cased, accents stripped, whitespace collapsed.
- Known payment-gateway prefixes are removed (`MERPAGO*`, `MP*`, `PEDIDOSYA*`, `DLO*`, `PAYU*`, and others as found).
- Reference tokens are stripped: long digit runs, mixed alphanumeric codes (`P1OIMC1A`, `MKX85MBL8GA0`), inline USD amounts (`USD 1,99`), installment markers (`C.01/12`, `Cuota 03/04`) and a trailing `SN`. Gateway prefixes are removed with or without `*` (`MERPAGO `, `MERPAGO*`, `DLOCAL*`). The same Merchant must get the same key every month.
- A bare gateway name with nothing after it yields no key, and never gets a Merchant Rule.

**Import pipeline** (in-process background work, ADR 0001)
1. **Quota.** Check per Household and calendar month: 10 PDF imports and 50 images. Imports FAILED on Minta's or the API's side don't count. Undone imports do count.
2. **Grouping.** Each PDF is its own import. Images uploaded together form one import. At most 5 files per upload and 5 images per import. A PDF may weigh up to 20 MB and an image up to 5 MB (the Claude API's per-image limit).
3. **Duplicate file.** A matching fileHash in the Household means immediate rejection (`409`), before any API call. Undone and FAILED imports don't block re-importing their file or Statement.
4. **Password.** Encrypted PDFs are first opened with an empty password (most bank PDFs only restrict permissions). Only when that fails does the import go to NEEDS_PASSWORD. The PDF is decrypted in memory with qpdf (its WebAssembly build, Apache-2.0; chosen over mupdf, which is AGPL). The password is never persisted or logged. A wrong password stays in NEEDS_PASSWORD with an error. An import left in NEEDS_PASSWORD for 2 hours becomes FAILED (its in-memory file is gone), and so does every NEEDS_PASSWORD import at backend start.
5. **Extraction.** Call the Statement Extractor. If the result is "not a statement" or "mixed screenshots", the import FAILED with that reason (it doesn't count against quota).
6. **Duplicate Statement.** If (Card Account, closingDate) was already imported, the import FAILED with a message naming the earlier import.
7. **Cards.** Upsert Cardholders (matched by name within the Household), Card Accounts and Cards. Remember which were created, for the import result.
8. **Lines into Expenses.** For each line that becomes an Expense:
   - **Category.** A Merchant Rule wins (not pending). Otherwise Claude's choice, pending when `confident` is false.
   - **Date.**
     - Purchases and installment 1: the purchase date.
     - Installments 2 and later: the closing date.
     - Taxes, interest and fees: the line date, or the closing date if it has none.
   - **Detail.** "{Merchant name}" plus " · cuota n/m" when it is an installment.
   - **Cardholder.** From the line's Card. Lines without a card get the primary Cardholder.
   - **Installment reconciliation.** An installment line looks for a PENDING Upcoming Installment with the same Card Account, merchantKey, purchaseDate, count and number. On a match it consumes that Upcoming Installment. Either way an Expense is created.
9. **Missing installments.** Remaining PENDING Upcoming Installments of that Card Account, expected on or before this closing month, become MISSING.
10. **Future installments.** Create Upcoming Installments for the installments after each installment line, unless they already exist. Store the Statement's per-month "cuotas a vencer" figures; they are aggregates, so they don't change individual Upcoming Installments.
11. **Duplicates and totals.**
    - **Possible duplicates:** a hand-entered Expense of the Household with equal amount and Currency, dated within ±3 days of a new imported Expense, is listed as a possible duplicate.
    - **Totals check:** compare, per Currency, the sum of this period's charges (purchases, installments, taxes, interest and fees, minus credits) with the period charges the Statement declares. "Saldo actual" is not comparable, because it carries the previous balance and payments.
12. **Finish.** Status becomes READY_FOR_REVIEW, or COMPLETED when nothing is pending and there are no duplicate candidates.
- **On backend start:** imports still PROCESSING become FAILED ("se interrumpió", not counted) and can be retried.
- **Concurrency:** several imports may run in parallel. Writes for one import happen in one transaction after extraction.

**API** (all authenticated, Household-scoped; another Household's resource is a 404)
- **Create:** `POST /api/statement-imports` (multipart: `files[]`) creates one import per PDF and one for the image group. It returns `202` with `[{ id, status }]`. Errors:
  - quota exceeded: `429` with remaining quota and reset date;
  - more than 5 files, unsupported type or oversize (PDF over 20 MB, image over 5 MB): `400`;
  - a file the Household already imported: `409`.
- **Read:**
  - `GET /api/statement-imports?active=true` returns the imports to show as status cards: not yet COMPLETED, or completed in the last 24h.
  - `GET /api/statement-imports/:id` returns the status and, when extracted, the result:
    - counts and totals per Currency, and the Currencies the Statement deals in (those it declares figures for or has lines in), so a peso-only Statement shows no dollar tile;
    - new Card Accounts, Cards and Cardholders;
    - refunds;
    - Upcoming Installments created;
    - the totals check;
    - review groups by Merchant: the import's Pending Review Expenses only, each group with its best-guess category;
    - unresolved duplicate candidates.
- **Act on an import:**
  - `POST /api/statement-imports/:id/password { password }` resumes an import waiting for its password.
  - `POST /api/statement-imports/:id/dismiss` takes a finished import off the status cards.
  - `POST /api/statement-imports/:id/retry` re-runs a FAILED import. That requires the file to be re-uploaded, so the endpoint answers `409` and the UI re-opens the picker. The originals are never stored.
  - `POST /api/statement-imports/:id/review` takes a batch:
    - `groups: [{ merchantKey, category: CategoryRef, remember: boolean, overrides: [{ expenseId, category }] }]`
    - `duplicates: [{ importedExpenseId, manualExpenseId, keep: "IMPORTED" | "BOTH" }]`

    Reviewed Expenses stop being pending. `remember` upserts the Merchant Rule. `keep: "IMPORTED"` deletes the hand-entered Expense but keeps a copy on the import, so undo restores it. `CategoryRef` is the existing SYSTEM / HOUSEHOLD / NEW shape.
  - `DELETE /api/statement-imports/:id` undoes the import:
    - deletes its Expenses, StatementLines and the Upcoming Installments it created;
    - restores Upcoming Installments it had consumed to PENDING (or MISSING) and those it flagged MISSING to PENDING;
    - restores the hand-entered Expenses its review replaced;
    - keeps Merchant Rules and Card Accounts;
    - answers `409` when a later import that still stands billed Upcoming Installments this one created: undo the later one first.
- **Upcoming Installments:** `GET /api/upcoming-installments` lists the Household's PENDING and MISSING ones; `POST /api/upcoming-installments/:id/dismiss` dismisses one ("No apareció").
- **Quota:** `GET /api/statement-imports/quota` returns `{ pdf: { used, limit }, images: { used, limit }, resetsOn }`.
- **Expenses:**
  - `GET /api/expenses` gains `?pendingReview=true`.
  - `PATCH /api/expenses/:id` accepts `rememberForMerchant: boolean` for imported Expenses.
  - `GET /api/expenses/pending-review/count` returns the count for the notice.
- **Cards:**
  - `GET /api/card-accounts` returns, per Card Account: alias, issuer, Cards with Cardholders, recent Statements (closing and due dates), and the commitment for the next Statement per Currency. The response also carries the overall commitment per Currency.
  - `PATCH /api/card-accounts/:id { alias }`.
  - `PATCH /api/cardholders/:id { name, userId }`.

**Frontend**
- A page-level drop zone on the Gastos route accepts files dragged anywhere.
- The "Importar resumen" button sits in the Gastos header, beside manual entry.
- HEIC images are converted to JPEG in the browser before upload.
- Status cards poll the active imports, about every 3 seconds while any is PROCESSING.
- Review is its own route (`/gastos/importaciones/[id]`).
- "Tarjetas" is a new route and nav item.
- The Expense list shows a person chip only when the person differs from the viewer, a "Por revisar" marker, and the pending notice.
- The inline edit of an imported Expense shows "Recordar para este comercio".

## UI & UX Decisions

**Screens:**
- **Gastos:** drop zone, import button, status cards, pending notice, list chips and markers.
- **Revisión de importación** (new).
- **Tarjetas** (new).

Patterns: DESIGN.md *App shell*, *Lists of records*, *Money*, *States*, *Search-as-you-type* (category picking), *Voice & copy*.

**Gastos: importing**
- **Drop zone.** Dragging a file over the page shows a full-page overlay on `bg-background/80` with a dashed `ring-primary` area. Text: "Soltá el resumen para importarlo". A secondary line: "PDF o capturas · hasta 5 archivos". Dropping unsupported files shows an inline error and doesn't start anything.
- **Button.** "Importar resumen" is a secondary button in the page header; manual entry stays the primary action. The first time a User imports, a short note under the picker says: "Leemos el resumen con Claude, de Anthropic. No guardamos el archivo."
- **Status cards** sit above the list, one per active import, with a compact row each:
  - **Procesando:** spinner icon plus "Leyendo tu resumen…" plus the file name.
  - **Necesita contraseña:** an inline password field and "Abrir".
  - **Lista para revisar:** "Visa Galicia · cierre 28/11 · 23 gastos, 4 por revisar" and a "Revisar" button.
  - **Completada:** a check, the same summary, and a dismiss control.
  - **Falló:** the reason in plain words and "Reintentar" (re-opens the picker).
  - **Quota:** a muted line shows when 2 or fewer imports remain.
- **Pending notice.** A slim banner above the list, "Tenés 4 gastos por revisar", links to the oldest import that still has pending Expenses.
- **List rows.**
  - A person chip ("Ana") in the meta line when the person isn't the viewer.
  - A small "Por revisar" badge (text, never color alone) on pending Expenses.
  - The Detail carries the Merchant and installment.

**Revisión de importación**
- **Header:** Card Account (alias or issuer and network), closing and due dates, and totals per Currency as stat tiles.
- **Totals check:** if the totals don't match, a warning panel shows the difference per Currency right under the header.
- **"Nuevo en esta importación":** new Card Accounts, Cards and Cardholders, refunds (amounts, not recorded), and Upcoming Installments created.
- **"Por revisar":** one row per Merchant group with the Merchant name, line count and total. Each group has:
  - the category combobox, prefilled with the best guess;
  - a "Recordar para este comercio" checkbox (on by default);
  - an expand toggle listing each line with its own category override.
- **"Posibles duplicados":** each pair side by side (imported vs. hand-entered), with "Quedarme con el importado" and "Son distintos".
- **Primary action:** "Guardar revisión", in a sticky bottom bar on mobile. A secondary action, "Dejar para después", returns to Gastos.
- **Deshacer:** a destructive text action at the bottom, confirmed in a dialog.
- **States:**
  - loading: skeletons matching the groups;
  - nothing pending: "Todo clasificado" with a link back;
  - error: inline, with retry.

**Tarjetas**
- **Commitment.** An overline plus stat tiles at the top: "Comprometido para los próximos resúmenes", ARS and USD separately.
- **Card Accounts.** Below, one card per Card Account:
  - alias (editable inline) and issuer;
  - its Cards (network, ••last four, Cardholder name, "adicional");
  - next-Statement commitment per Currency;
  - recent Statements;
  - Cuotas pendientes, collapsible, with "No apareció" ones flagged and a "Descartar" action.
- **Cardholders.** A section listing them, each with editable name and "Vincular a un usuario" (shown only when the Household has other Users).
- **Empty state:** "Todavía no importaste resúmenes" plus a link to Gastos.

**Responsive**
- **390px:**
  - drag and drop is irrelevant; the import button is the path;
  - status cards stack;
  - review groups are full width, with the line overrides in a disclosure;
  - the "Guardar revisión" bar is sticky.
- **1440px:** the review screen uses `max-w-5xl`, with groups in a single column and the summary tiles in a row. Tarjetas shows Card Accounts in a two-column grid.

**Copy:** voseo, errors say what happened and what to do. Examples:
- "Este resumen ya lo importaste el 03/12."
- "La contraseña no es correcta. Probá otra vez."
- "Llegaste al límite de este mes. Se renueva el 1/12."

**DESIGN.md:** add a "File drop zone" pattern and an "Async job status card" pattern.

## Testing Decisions

- **What makes a good test:** it asserts externally observable behaviour: HTTP status and body, effects observable through the API, and rendered DOM after interactions. It never checks internals.
- **Primary seam: the backend HTTP boundary** (supertest against Nest and the real MySQL, extending the existing e2e suites). The Statement Extractor is replaced by a fake returning hand-written extractions keyed by fixture file. Covers:
  - **Import lifecycle:** status transitions and the import result.
  - **What gets recorded:** each line kind → Expense / ignored / reported; USD lines; installment dates and Details.
  - **Classification precedence:** Merchant Rule > confident guess > pending.
  - **Review:** group classification, overrides, `remember` upserting rules, creating categories through review.
  - **Rules learned on the next import:** a second import of the same Merchant arrives classified and not pending.
  - **Duplicate Statements:** by file hash and by Card Account + closing date.
  - **Hand-entered duplicates:** keep the imported one, or keep both.
  - **Installments:** Upcoming Installments created, reconciled without duplicates, MISSING when absent, dismissal.
  - **Cards:** automatic creation of Card Accounts, Cards and Cardholders, including the unified two-card Statement.
  - **Totals:** totals mismatch reporting.
  - **Undo:** restores consumed Upcoming Installments and keeps rules.
  - **Quota:** limits and which failures count.
  - **Interrupted imports:** marked failed at startup.
  - **Household scope:** visibility and editing; isolation between Households (another Household's import, Card Account, Cardholder, Expense → 404); the commitment computation.
- **Unit tests:**
  - Merchant normalization, table-driven.
  - PDF decryption: a password-protected PDF generated in the test, right and wrong password.
  - The Claude adapter's request building (document vs. image blocks, schema, cached catalog), asserted on the request it would send and never on the network.
- **Extraction eval** (manual, not CI):
  - A script runs the real Claude adapter over redacted real Statements and their expected extractions.
  - Samples: the user's BBVA Visa, Naranja X (unified) and Banco Provincia Visa Statements, plus a screenshot set when available. Samples and expected extractions contain personal data and stay out of git (the script takes their directory as an argument).
  - It reports line recall/precision, amount and Currency accuracy, installment parsing, Cardholder and Card attribution, and the totals check.
  - It runs when the prompt, schema or model changes. It is built with the User's sample Statements when implementation starts.
- **Frontend component tests** (Vitest + RTL, network mocked at fetch, like the existing specs):
  - drop zone and file validation;
  - status cards for every state, including password entry;
  - pending notice;
  - review screen: group classify, override, remember toggle, duplicates, save, undo confirmation;
  - Tarjetas: commitment tiles, alias edit, cuotas pendientes dismissal;
  - list chips and badges.
- **UI work:** passes the ui-design visual loop (390px and 1440px, light and dark).

## Out of Scope

- Screenshots from payment apps (Mercado Pago, DolarApp) and bank account statements.
- Recording refunds or credits as negative Expenses or a new concept.
- A Merchant Rules management screen.
- Deleting Card Accounts, Cards or Cardholders.
- Filtering by person; per-person totals.
- Household invitations (Cardholders can be linked to Users, but inviting Users is separate work).
- Billing or per-user metering beyond the monthly import quota.
- Storing original Statement files.

## Further Notes

- Upcoming Installments carry the Currency of their line. USD installments stay USD.
- The commitment for a Card Account's next Statement is, per Currency, the "cuotas a vencer" figure its latest Statement declares for that month. When the Statement declares none, it is the sum of its PENDING Upcoming Installments expected that month. When both exist and differ, the Tarjetas screen notes it (the declared figure includes installments of purchases made before the first import). It is a floor: new purchases add to it.
- **Formats seen in real Statements** (BBVA Visa, Naranja X, Banco Provincia Visa): last four digits often absent; Naranja X has no account number and labels its two cards "Naranja X" and "NX Visa"; installment notations `C.01/12`, `Cuota 03/04`, `05/06`; `01` means a single payment and `Deb.Aut.` a recurring debit; taxes can sit inside the purchases table; debt transfers between currencies appear as lines; negatives use leading or trailing minus; merchants carry reference codes that change monthly. Details for implementers live outside the repo with the samples.
- Cardholder matching by name is exact after normalization (case, accents, spacing). A misspelled name on a Statement creates a second Cardholder, which the User can correct by linking or renaming (merging Cardholders is out of scope).
- The extraction eval's samples are real and unredacted, so they never enter the repository.
