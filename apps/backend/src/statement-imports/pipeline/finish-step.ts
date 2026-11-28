import { Prisma } from '../../generated/prisma/client.js';
import type { CardDirectory } from './cards-step.js';
import type { ImportContext, ReadStatement } from './import-context.js';
import type { CurrencyTotals } from './lines-step.js';

function decimalOrNull(value: string | null | undefined): Prisma.Decimal | null {
  return value == null ? null : new Prisma.Decimal(value);
}

/**
 * Pipeline step 12: store what was learnt about the Statement (Card Account,
 * dates, declared and extracted totals, the "cuotas a vencer" aggregates)
 * and close the import: READY_FOR_REVIEW while any of its Expenses is
 * Pending Review, else COMPLETED. Duplicate candidates (ticket 07) will
 * also keep it in review.
 */
export async function finishImport(
  tx: Prisma.TransactionClient,
  context: ImportContext,
  extraction: ReadStatement,
  cards: CardDirectory,
  extractedCharges: CurrencyTotals,
): Promise<void> {
  const { statement } = extraction;
  const { ARS, USD } = statement.totals;
  const pendingReview = await tx.expense.count({
    where: { statementImportId: context.importId, pendingReview: true },
  });

  await tx.statementImport.update({
    where: { id: context.importId },
    data: {
      // Ticket 07 adds duplicate candidates to what keeps an import in review.
      status: pendingReview > 0 ? 'READY_FOR_REVIEW' : 'COMPLETED',
      finishedAt: new Date(),
      cardAccountId: cards.cardAccountId,
      closingDate: new Date(`${statement.closingDate}T00:00:00.000Z`),
      dueDate: new Date(`${statement.dueDate}T00:00:00.000Z`),
      declaredBalanceDueArs: decimalOrNull(ARS?.balanceDue),
      declaredBalanceDueUsd: decimalOrNull(USD?.balanceDue),
      declaredPreviousBalanceArs: decimalOrNull(ARS?.previousBalance),
      declaredPreviousBalanceUsd: decimalOrNull(USD?.previousBalance),
      declaredPaymentsArs: decimalOrNull(ARS?.payments),
      declaredPaymentsUsd: decimalOrNull(USD?.payments),
      declaredChargesArs: decimalOrNull(ARS?.periodCharges),
      declaredChargesUsd: decimalOrNull(USD?.periodCharges),
      extractedChargesArs: extractedCharges.ARS,
      extractedChargesUsd: extractedCharges.USD,
      upcomingInstallmentTotals: extraction.upcomingInstallmentTotals ?? Prisma.DbNull,
    },
  });
}
