# Installments are recorded one Expense per billed installment; future ones are not Expenses

A purchase in installments ("cuotas") is recorded as one **Expense** per installment, dated in the month the **Statement** bills it (purchase date for a single payment or the first installment, the Statement's closing date for later ones), never as the full amount on the purchase date. This follows ADR 0002's rule that Minta records what actually left the pocket, and makes monthly totals match what the card charged. Installments not yet billed are **Upcoming Installment**s: they never count in totals, they give the commitment for the next Statement, and they are reconciled when the Statement that bills them is imported (same Card Account, Merchant, purchase date, installment count and number), which is what prevents duplicates.

## Considered Options

- Full amount on the purchase date (accrual): rejected because monthly totals would stop matching card charges, and the remaining installments would have to be tracked as payments, a concept Minta doesn't have.
- Creating future installments as Expenses up front: rejected because totals for future months would include money not yet charged, and a cancelled purchase would leave phantom Expenses.
