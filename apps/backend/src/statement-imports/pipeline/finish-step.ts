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
 * and close the import. It is COMPLETED while nothing can be pending yet;
 * review (ticket 04) and duplicates (ticket 07) will end it in
 * READY_FOR_REVIEW instead.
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

  await tx.statementImport.update({
    where: { id: context.importId },
    data: {
      status: 'COMPLETED',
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
