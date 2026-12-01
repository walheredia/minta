# Statement Payments are not Expenses, and full or partial is declared by the User

Paying a **Statement** settles card debt whose spending was already recorded, line by line, as **Expense**s when the Statement was imported (ADR 0007). A **Statement Payment** is therefore its own concept, attached to one Statement, and never counts in Expense totals. Once a Statement has a Statement Payment, its **Commitment** for that month is what was actually paid, in the **Currency** it was paid in (ADR 0002), instead of the printed balance due.

Whether a payment is full or partial is declared by the **User**, not computed. In Argentina a USD balance is often paid in pesos, pesos and saved dollars can pay the same Statement, and promotions such as Naranja X's "Plan Z" let part of the balance move to later installments; any comparison between the amounts paid and the balance due would misjudge these common cases.

## Considered Options

- Recording the payment as an Expense: rejected because the same money would be counted twice (once per billed line, once as the payment).
- Deriving full/partial from amounts paid vs. balance due: rejected because it needs an exchange rate Minta never applies to stored figures (ADR 0002) and cannot see Plan Z deferrals.
- Projecting the unpaid rest of a partial payment onto the next month: rejected because the next Statement's balance due already carries it (with interest), so it would be counted twice once that Statement is imported.
