import { z } from 'zod';

/**
 * The typed result of reading one Statement (ADR 0008). Claude's structured
 * output is constrained to this schema's JSON Schema and validated against it
 * again on arrival; the e2e fixtures are written in the same shape.
 *
 * Line amounts are positive decimal strings ("1234.56"): the line `kind`, not
 * the sign, says whether money went out (purchase) or came back (refund).
 */

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe('YYYY-MM-DD');
const amount = z
  .string()
  .regex(/^\d+(\.\d{1,2})?$/)
  .describe('Positive amount with a dot as decimal separator, e.g. "15432.10"');
const signedAmount = z
  .string()
  .regex(/^-?\d+(\.\d{1,2})?$/)
  .describe('Amount with a dot as decimal separator, negative allowed, e.g. "-120.50"');
const currency = z.enum(['ARS', 'USD']);
const lastFour = z.string().regex(/^\d{4}$/);

export const STATEMENT_LINE_KINDS = [
  'PURCHASE',
  'INSTALLMENT',
  'TAX',
  'INTEREST',
  'FEE',
  'PAYMENT',
  'REFUND',
  'ADJUSTMENT',
] as const;

export const extractedCategorySchema = z.object({
  source: z.enum(['SYSTEM', 'HOUSEHOLD']),
  id: z.string().describe('Id of an existing category from the catalog'),
});

export const extractedLineSchema = z.object({
  cardLabel: z
    .string()
    .nullable()
    .describe('The card the line was charged to, as labelled on the Statement (e.g. "NX Visa"); null if not shown'),
  cardLastFour: lastFour.nullable().describe('Last four digits of that card, if shown'),
  cardholderName: z
    .string()
    .nullable()
    .describe('The cardholder whose section lists the line ("Consumos de <name>"); null if not shown'),
  date: isoDate.nullable().describe('Purchase date (for installments, the original purchase date)'),
  rawMerchant: z.string().describe('Merchant text exactly as printed'),
  merchantName: z.string().describe('Human-friendly merchant name, e.g. "Zapatería Luis"'),
  amount,
  currency,
  kind: z.enum(STATEMENT_LINE_KINDS),
  installmentNumber: z.number().int().nullable(),
  installmentCount: z.number().int().nullable(),
  category: extractedCategorySchema
    .nullable()
    .describe('Chosen category; null for PAYMENT, REFUND and ADJUSTMENT lines'),
  confident: z.boolean().describe('False when no category clearly fits'),
});

export const extractedCardSchema = z.object({
  label: z.string().describe('Card product as labelled on the Statement, e.g. "Visa Gold", "Naranja X", "NX Visa"'),
  network: z.string().nullable().describe('Card network: "Visa", "Mastercard", "American Express"…; null if unknown'),
  lastFour: lastFour.nullable().describe('Last four digits, only when printed'),
  cardholderName: z.string(),
  additional: z.boolean().describe('True for an additional (extension) card'),
});

const currencyTotalsSchema = z
  .object({
    balanceDue: signedAmount.nullable().describe('"Saldo actual" / "total a pagar"'),
    previousBalance: signedAmount.nullable().describe('"Saldo anterior"'),
    payments: signedAmount
      .nullable()
      .describe('Net payments and adjustments that reduced the balance this period, as a positive figure'),
    periodCharges: signedAmount
      .nullable()
      .describe("This period's charges minus credits, only when the Statement prints that subtotal"),
  })
  .nullable();

export const upcomingInstallmentMonthSchema = z.object({
  month: z.string().regex(/^\d{4}-\d{2}$/).describe('YYYY-MM'),
  ARS: amount.nullable(),
  USD: amount.nullable(),
  includesLaterMonths: z
    .boolean()
    .describe('True when this figure groups this month and all later ones'),
});

export const statementExtractionSchema = z.object({
  isStatement: z.boolean().describe('False when the file is not a credit card Statement'),
  mixedScreenshots: z
    .boolean()
    .describe('True when the images belong to different Statements'),
  statement: z
    .object({
      issuer: z.string().describe('Short issuer name, e.g. "Galicia", "Naranja X"'),
      accountSuffix: z
        .string()
        .nullable()
        .describe('Last 4 digits of the account number; null when none is printed'),
      closingDate: isoDate,
      dueDate: isoDate,
      totals: z.object({ ARS: currencyTotalsSchema, USD: currencyTotalsSchema }),
    })
    .nullable(),
  cards: z.array(extractedCardSchema),
  lines: z.array(extractedLineSchema),
  upcomingInstallmentTotals: z
    .array(upcomingInstallmentMonthSchema)
    .nullable()
    .describe('The "cuotas a vencer" section as printed, per month; null when absent'),
});

export type StatementExtraction = z.infer<typeof statementExtractionSchema>;
export type ExtractedStatement = NonNullable<StatementExtraction['statement']>;
export type ExtractedLine = z.infer<typeof extractedLineSchema>;
export type ExtractedCard = z.infer<typeof extractedCardSchema>;
export type ExtractedLineKind = ExtractedLine['kind'];

/** JSON Schema handed to Claude's structured output (`output_config.format`). */
export function statementExtractionJsonSchema(): Record<string, unknown> {
  const { $schema: _ignored, ...schema } = z.toJSONSchema(statementExtractionSchema, {
    target: 'draft-2020-12',
  });
  return schema;
}
