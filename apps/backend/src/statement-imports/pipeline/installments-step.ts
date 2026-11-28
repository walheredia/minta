import { Prisma } from '../../generated/prisma/client.js';
import type { ExtractedLine } from '../extractor/statement-extraction.schema.js';
import { merchantKeyOf } from '../merchant-key.js';
import type { CardDirectory } from './cards-step.js';
import type { ImportContext, ReadStatement } from './import-context.js';
import { installmentOf } from './lines-step.js';

const MERCHANT_NAME_MAX_LENGTH = 120;

/** An installment line that can be followed across Statements. */
interface PlanLine {
  line: ExtractedLine;
  number: number;
  count: number;
  /** Identity of its purchase plan: Card Account, Merchant, purchase date, count. */
  plan: {
    cardAccountId: string;
    merchantKey: string | null;
    purchaseDate: Date;
    count: number;
  };
  planKey: string;
}

function toDate(isoDate: string): Date {
  return new Date(`${isoDate}T00:00:00.000Z`);
}

/** First day of the month `monthsLater` months after `isoDate`'s month (UTC). */
export function billingMonth(isoDate: string, monthsLater: number): Date {
  const date = toDate(isoDate);
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + monthsLater, 1));
}

/**
 * The Statement's installment lines that carry what reconciliation needs:
 * n/m and the original purchase date. A line without a purchase date still
 * becomes its Expense, but can't be matched to a plan.
 */
function planLinesOf(extraction: ReadStatement, cardAccountId: string): PlanLine[] {
  const planLines: PlanLine[] = [];
  for (const line of extraction.lines) {
    const installment = installmentOf(line);
    if (!installment || !line.date) continue;
    const plan = {
      cardAccountId,
      merchantKey: merchantKeyOf(line.rawMerchant),
      purchaseDate: toDate(line.date),
      count: installment.count,
    };
    planLines.push({
      line,
      ...installment,
      plan,
      planKey: `${plan.merchantKey ?? ''}|${line.date}|${plan.count}`,
    });
  }
  return planLines;
}

/**
 * Pipeline steps 8 (installment reconciliation), 9 and 10 (ADR 0007).
 *
 * - Each billed installment consumes the Upcoming Installment that expected
 *   it (same Card Account, Merchant key, purchase date, count and number),
 *   which becomes BILLED. Its Expense was recorded by the lines step.
 * - The Card Account's Upcoming Installments still PENDING and expected on or
 *   before this closing month didn't show up: they become MISSING.
 * - The installments after each billed one become Upcoming Installments,
 *   unless an earlier Statement already created them. A plan first seen
 *   mid-way (5/12) only gets the later ones.
 */
export async function reconcileInstallments(
  tx: Prisma.TransactionClient,
  context: ImportContext,
  extraction: ReadStatement,
  cards: CardDirectory,
): Promise<void> {
  const { closingDate } = extraction.statement;
  const planLines = planLinesOf(extraction, cards.cardAccountId);

  for (const { plan, number } of planLines) {
    // A late installment may still arrive after being flagged as missing.
    const expected = await tx.upcomingInstallment.findFirst({
      where: { ...plan, number, status: { in: ['PENDING', 'MISSING'] } },
      orderBy: [{ status: 'asc' }, { createdAt: 'asc' }],
      select: { id: true },
    });
    if (expected) {
      await tx.upcomingInstallment.update({
        where: { id: expected.id },
        data: { status: 'BILLED', consumedByStatementImportId: context.importId },
      });
    }
  }

  await tx.upcomingInstallment.updateMany({
    where: {
      cardAccountId: cards.cardAccountId,
      status: 'PENDING',
      expectedBillingMonth: { lte: billingMonth(closingDate, 0) },
    },
    data: { status: 'MISSING', markedMissingByStatementImportId: context.importId },
  });

  // Two plans on one Statement with the same identity (same Merchant, day
  // and count) are two purchases: the n-th such line needs n of each later
  // Upcoming Installment.
  const occurrences = new Map<string, number>();
  for (const { line, plan, number, count, planKey } of planLines) {
    const occurrence = occurrences.get(planKey) ?? 0;
    occurrences.set(planKey, occurrence + 1);

    for (let later = number + 1; later <= count; later++) {
      const existing = await tx.upcomingInstallment.count({ where: { ...plan, number: later } });
      if (existing > occurrence) continue;
      await tx.upcomingInstallment.create({
        data: {
          ...plan,
          householdId: context.householdId,
          merchantName: line.merchantName.trim().slice(0, MERCHANT_NAME_MAX_LENGTH),
          number: later,
          amount: new Prisma.Decimal(line.amount),
          currency: line.currency,
          expectedBillingMonth: billingMonth(closingDate, later - number),
          sourceStatementImportId: context.importId,
        },
      });
    }
  }
}

/**
 * Why an import can't be undone yet: a later import, still standing, billed
 * Upcoming Installments this one created, and undoing this one would delete
 * that history. Null when nothing stands in the way.
 */
export async function undoBlockedByLaterBilling(
  tx: Prisma.TransactionClient,
  importId: string,
): Promise<string | null> {
  const billed = await tx.upcomingInstallment.findFirst({
    where: { sourceStatementImportId: importId, status: 'BILLED', consumedByImport: { undoneAt: null } },
    select: { consumedByImport: { select: { closingDate: true } } },
    orderBy: { expectedBillingMonth: 'desc' },
  });
  if (!billed) return null;
  const closingDate = billed.consumedByImport?.closingDate;
  const closing = closingDate
    ? ` del resumen que cierra el ${String(closingDate.getUTCDate()).padStart(2, '0')}/${String(closingDate.getUTCMonth() + 1).padStart(2, '0')}`
    : ' posterior';
  return `Primero deshacé la importación${closing}: ya cobró cuotas de esta.`;
}

/**
 * Undoes what an import did to Upcoming Installments: the ones it billed go
 * back to what they were (PENDING, or MISSING if an earlier Statement had
 * flagged them), the ones it flagged as missing are PENDING again, and the
 * ones it created are deleted. The undo of a whole import (ticket 03) calls
 * this inside its transaction.
 */
export async function undoInstallments(tx: Prisma.TransactionClient, importId: string): Promise<void> {
  await tx.upcomingInstallment.updateMany({
    where: { consumedByStatementImportId: importId, markedMissingByStatementImportId: null },
    data: { status: 'PENDING', consumedByStatementImportId: null },
  });
  await tx.upcomingInstallment.updateMany({
    where: { consumedByStatementImportId: importId },
    data: { status: 'MISSING', consumedByStatementImportId: null },
  });
  await tx.upcomingInstallment.updateMany({
    where: { markedMissingByStatementImportId: importId, status: 'MISSING' },
    data: { status: 'PENDING', markedMissingByStatementImportId: null },
  });
  await tx.upcomingInstallment.deleteMany({ where: { sourceStatementImportId: importId } });
}
