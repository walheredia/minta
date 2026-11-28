import { Prisma } from '../../generated/prisma/client.js';
import type { ExpenseCategoryColumns } from '../../expense-categories/expense-categories.service.js';
import { normalizeCategoryKey } from '../../expense-categories/category-name.js';
import type { ExtractedLine, ExtractedLineKind } from '../extractor/statement-extraction.schema.js';
import type { CatalogCategory } from '../extractor/statement-extractor.js';
import { merchantKeyOf } from '../merchant-key.js';
import { merchantRulesFor } from '../review/merchant-rules.js';
import type { CardDirectory } from './cards-step.js';
import type { Extracted, ImportContext } from './import-context.js';

type Currency = 'ARS' | 'USD';
export type CurrencyTotals = Record<Currency, Prisma.Decimal>;

/** What the lines add up to, per Currency, for the totals check. */
export interface LineTotals {
  /** This period's charges: charge kinds minus refunds. */
  charges: CurrencyTotals;
  /** ADJUSTMENT lines: they move the balance without being charges. */
  adjustments: CurrencyTotals;
}

/** Line kinds recorded as Expenses: everything that is spending. */
const EXPENSE_KINDS: ReadonlySet<ExtractedLineKind> = new Set(['PURCHASE', 'INSTALLMENT', 'TAX', 'INTEREST', 'FEE']);

/** Kinds that add to the period's charges for the totals check. */
const CHARGE_KINDS: ReadonlySet<ExtractedLineKind> = new Set([
  'PURCHASE',
  'INSTALLMENT',
  'TAX',
  'INTEREST',
  'FEE',
]);

const DETAIL_MAX_LENGTH = 200;
const MERCHANT_NAME_MAX_LENGTH = 120;

function toDate(isoDate: string): Date {
  return new Date(`${isoDate}T00:00:00.000Z`);
}

/** The line's installment as n/m, when it is a well-formed installment line. */
export function installmentOf(line: ExtractedLine): { number: number; count: number } | null {
  const { kind, installmentNumber: number, installmentCount: count } = line;
  if (kind !== 'INSTALLMENT' || number == null || count == null) return null;
  if (number < 1 || count < 1 || number > count) return null;
  return { number, count };
}

/**
 * When an Expense happened (ADR 0007): the purchase date for purchases and
 * for a first installment; the closing date, when the Statement bills it,
 * for later installments; taxes, interest and fees on their own date, or the
 * closing date when the line has none.
 */
export function expenseDate(line: ExtractedLine, closingDate: string): Date {
  const installment = installmentOf(line);
  if (installment && installment.number > 1) return toDate(closingDate);
  return toDate(line.date ?? closingDate);
}

/** The automatic Detail: the Merchant as a person would write it, plus " · cuota n/m". */
export function expenseDetail(line: ExtractedLine): string {
  const installment = installmentOf(line);
  const suffix = installment ? ` · cuota ${installment.number}/${installment.count}` : '';
  return line.merchantName.trim().slice(0, DETAIL_MAX_LENGTH - suffix.length) + suffix;
}

/** How a new imported Expense is classified. */
interface Classification {
  columns: ExpenseCategoryColumns;
  pendingReview: boolean;
}

function columnsOf(category: CatalogCategory): ExpenseCategoryColumns {
  return category.source === 'SYSTEM'
    ? { systemCategoryId: category.id, householdCategoryId: null }
    : { systemCategoryId: null, householdCategoryId: category.id };
}

/**
 * Classification precedence (spec, step 8):
 * 1. the Household's Merchant Rule, not pending;
 * 2. Claude's confident choice, not pending;
 * 3. Claude's unsure choice, marked Pending Review.
 * A choice outside the catalog falls back to "Otros", pending.
 */
function classify(
  line: ExtractedLine,
  rule: ExpenseCategoryColumns | undefined,
  catalog: CatalogCategory[],
): Classification {
  if (rule) return { columns: rule, pendingReview: false };

  const chosen = line.category
    ? catalog.find((category) => category.id === line.category!.id && category.source === line.category!.source)
    : undefined;
  if (chosen) return { columns: columnsOf(chosen), pendingReview: !line.confident };

  const otros = catalog.find(
    (candidate) => candidate.source === 'SYSTEM' && normalizeCategoryKey(candidate.name) === 'otros',
  );
  if (!otros) {
    throw new Error('The System Category catalog has no "Otros".');
  }
  return { columns: columnsOf(otros), pendingReview: true };
}

/**
 * Pipeline step 8: store every Statement Line and record the ones that are
 * spending as Expenses of the Household, each with its Cardholder, Merchant,
 * Detail and category. Payments and adjustments are ignored and refunds only
 * reported. Returns the period's extracted charges and adjustments per Currency.
 */
export async function recordLines(
  tx: Prisma.TransactionClient,
  context: ImportContext,
  { extraction, catalog }: Extracted,
  cards: CardDirectory,
): Promise<LineTotals> {
  const charges: CurrencyTotals = { ARS: new Prisma.Decimal(0), USD: new Prisma.Decimal(0) };
  const adjustments: CurrencyTotals = { ARS: new Prisma.Decimal(0), USD: new Prisma.Decimal(0) };
  const { closingDate } = extraction.statement;
  const rules = await merchantRulesFor(
    tx,
    context.householdId,
    extraction.lines.map((line) => merchantKeyOf(line.rawMerchant)),
  );

  for (const line of extraction.lines) {
    const { cardId, cardholderId } = cards.attribute(line);
    const merchantKey = merchantKeyOf(line.rawMerchant);
    const merchantName = line.merchantName.trim().slice(0, MERCHANT_NAME_MAX_LENGTH);
    const amount = new Prisma.Decimal(line.amount);

    if (CHARGE_KINDS.has(line.kind)) charges[line.currency] = charges[line.currency].plus(amount);
    if (line.kind === 'REFUND') charges[line.currency] = charges[line.currency].minus(amount);
    if (line.kind === 'ADJUSTMENT') adjustments[line.currency] = adjustments[line.currency].plus(amount);

    let expenseId: string | null = null;
    if (EXPENSE_KINDS.has(line.kind)) {
      const { columns, pendingReview } = classify(line, merchantKey ? rules.get(merchantKey) : undefined, catalog);
      const expense = await tx.expense.create({
        data: {
          amount,
          currency: line.currency,
          occurredAt: expenseDate(line, closingDate),
          detail: expenseDetail(line),
          householdId: context.householdId,
          userId: context.startedByUserId,
          statementImportId: context.importId,
          cardholderId,
          merchantKey,
          merchantName,
          pendingReview,
          ...columns,
        },
        select: { id: true },
      });
      expenseId = expense.id;
    }

    await tx.statementLine.create({
      data: {
        statementImportId: context.importId,
        cardId,
        cardholderId,
        kind: line.kind,
        rawMerchant: line.rawMerchant.slice(0, 200),
        merchantName,
        merchantKey,
        date: line.date ? toDate(line.date) : null,
        amount,
        currency: line.currency,
        installmentNumber: line.installmentNumber,
        installmentCount: line.installmentCount,
        expenseId,
      },
    });
  }

  return { charges, adjustments };
}
