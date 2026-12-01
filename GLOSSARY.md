# Minta

Personal and household finance tracking for the Argentine market: expense control and analysis first, with income tracking, shared household expenses, and (later) investment/asset monitoring.

## Language

**User**:
An individual person with an account in Minta.
_Avoid_: Account, member (on its own)

**Household**:
A group of one or more **User**s who share everything they record: every member sees and can edit every **Expense** of the Household, its **Household Category**s, **Card Account**s and **Merchant Rule**s. Every **User** belongs to exactly one Household, even if it contains only themselves. Shown to end users as "Hogar".
_Avoid_: Family, group

**Expense**:
A recorded cash outflow, entered by a **User** (by hand or through a **Statement Import**), kept in whichever **Currency** it actually occurred in, classified under exactly one **Expense Category**, with an optional free-text **Detail**. An Expense imported from a **Statement** also records the **Cardholder** who spent it. A purchase in installments is one Expense per installment, each in the month its **Statement** bills it. Every Expense belongs to the recording User's **Household** and is visible to all its members; there are no private Expenses. Shown to end users as "Gasto".
_Avoid_: Transaction, purchase, personal expense, shared expense

**Currency**:
The denomination an **Expense** (or **Income**) actually moved in: ARS or USD. Reflects what really left the **User**'s pocket (e.g. a USD-denominated subscription charged to an ARS card is an ARS Expense; one paid from USD savings is a USD Expense) — never a derived or converted value. Totals are kept separate per Currency; nothing is auto-converted or summed across currencies.

**Reference Exchange Rate**:
A rate the **User** configures manually (official/blue/tarjeta, plus the impuesto PAIS percentage) used only to *display* an estimated ARS-equivalent next to USD **Expense** totals. Never stored on or used to compute the **Expense** itself.

**Expense Category**:
The classification an **Expense** is grouped under for analysis (e.g. "Panadería", "Combustible"). Every Expense Category is either a **System Category** or a **Household Category**. Shown to end users as "Tipo de gasto".
_Avoid_: Description, type, classifier, tag

**System Category**:
An **Expense Category** predefined by Minta and available to every **Household**. **User**s cannot create, rename or remove them.
_Avoid_: Default category, factory category

**Household Category**:
An **Expense Category** created by a member of a **Household** and visible only to that Household's members, never to other Households.
_Avoid_: Custom category, user category

**Detail**:
Optional free text on an **Expense** that adds context beyond its **Expense Category** (e.g. "facturas para el domingo"). Shown to end users as "Detalle".
_Avoid_: Description, note

**Pending Review**:
The state of an imported **Expense** whose **Expense Category** was a best guess and still needs the **User** to confirm or change it. It counts in totals like any other Expense. Shown to end users as "Por revisar".
_Avoid_: Unclassified, draft

### Cards and statements

**Cardholder**:
A person within a **Household** who holds a **Card**. May or may not be a **User** (e.g. a spouse without an account); when they sign up, their Cardholder is linked to their User. Shown to end users as "Titular".
_Avoid_: Owner, member

**Card Account**:
A credit card account that receives one **Statement** per billing period, identified by its issuer (bank or fintech) and account number, or by issuer and primary **Cardholder** when the Statement shows no account number. Holds one or more **Card**s (e.g. Naranja X issues several cards on one unified statement). Shown to end users as "Cuenta de tarjeta".
_Avoid_: Bank account

**Card**:
One physical or virtual card within a **Card Account**, identified by the label its Statement uses (e.g. "Visa Gold", "Naranja X", "NX Visa") plus its last four digits when the Statement shows them, and held by one **Cardholder** (the primary holder or an additional one). Shown to end users as "Tarjeta".

**Statement**:
The document a **Card Account** issues for one billing period, identified by the Card Account and its closing date, with a due date and totals. Shown to end users as "Resumen".
_Avoid_: Bill, invoice, extract

**Statement Line**:
One row of a **Statement**: a purchase or installment, a tax, interest, a fee, a payment, a refund, or an adjustment (e.g. a previous USD balance converted to pesos). Purchases, installments, taxes, interest and fees become **Expense**s; payments and adjustments are ignored; refunds are reported but not recorded. Shown to end users as "Movimiento".
_Avoid_: Transaction

**Statement Import**:
One upload of a **Statement** file (PDF or image) and its outcome. A Statement can only be imported once. Shown to end users as "Importación".

**Merchant**:
The business a **Statement Line** names, after normalization (payment-gateway prefixes such as `MERPAGO*` removed, so "MERPAGO*ZAPATERIA LUIS" and "ZAPATERIA LUIS" are the same Merchant). Shown to end users as "Comercio".
_Avoid_: Vendor, store, payee

**Merchant Rule**:
A **Household**'s remembered association between a **Merchant** and an **Expense Category**, created when a **User** classifies an imported **Expense** from that Merchant. On later imports it classifies that Merchant's lines directly, ahead of any automatic guess. Shown to end users as "Regla de comercio".
_Avoid_: Mapping, memory

**Upcoming Installment**:
A future installment of a purchase seen on a **Statement** (e.g. 2/3 and 3/3 once 1/3 is billed), expected on a later Statement of the same **Card Account**. Not an **Expense**: it never counts in totals, and it becomes an Expense when the Statement that bills it is imported. If that Statement arrives without it, it is flagged as missing for the **User** to dismiss. Upcoming Installments feed the **Commitment** of months whose Statement has not been imported yet. Shown to end users as "Cuota pendiente".
_Avoid_: Future expense, scheduled expense

**Commitment**:
What a **Household** owes its **Card Account**s in one calendar month, per **Currency**, never added across currencies. Each **Statement** counts in the month of its due date; a future Statement's due date is estimated from the latest Statement's closing-to-due gap. Per Card Account and month, the figure is, in order of precedence: **paid** (the **Statement Payment**'s amounts, in the Currency each was paid in), **due** (the imported Statement's printed balance due, or the one computed from its extracted figures), or **floor** (for a Statement not imported yet: the "cuotas a vencer" figure the latest Statement declares for that month, else the sum of its **Upcoming Installment**s; a figure grouping several months is never used for one month). A floor is a minimum: new purchases add to it. Shown to end users as "Compromiso" ("pagado", "a pagar", "mínimo").
_Avoid_: Forecast, budget, next-statement total

**Statement Payment**:
What the **Household** paid on one **Statement**: an ARS amount, a USD amount or both (pesos and saved dollars can pay the same Statement), the payment date, and whether the **User** declares it a full or partial payment. At most one per Statement; any member can record, edit or remove it. Not an **Expense**: it never counts in Expense totals. The unpaid rest of a partial payment is not projected; it reaches the next Statement's balance due. Shown to end users as "Pago del resumen" ("Pagado", "Pago parcial", "Sin pagar").
_Avoid_: Expense, transfer, settlement
