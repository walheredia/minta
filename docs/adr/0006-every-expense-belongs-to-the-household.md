# Every Expense belongs to the Household; there are no private Expenses

Every **Expense** belongs to the recording **User**'s **Household** and every member can see, edit and delete it, whether it was entered by hand or imported from a **Statement**. We dropped the Personal / Shared distinction (the `visibility` column the schema already had) because the product's job is household finance: importing a spouse's card **Statement** only makes sense if everyone in the Household sees the result, and keeping a second, private visibility class would double the rules for listing, totals, editing and imports for a case nobody asked for. Monthly totals are therefore Household totals.

## Consequences

- Lists, totals and edits are scoped by Household, not by User; the existing `userId` stays as "who recorded it".
- Reintroducing private Expenses later would be a migration plus a new visibility rule everywhere Expenses are read.
