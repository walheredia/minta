import { z } from 'zod';

/**
 * The typed result of reading one Statement (ADR 0008). Claude's structured
 * output is constrained to this schema's JSON Schema and validated against it
 * again on arrival; the e2e fixtures are written in the same shape.
 *
 * Line amounts are positive decimal strings ("1234.56"): the line `kind`, not
 * the sign, says whether money went out (purchase) or came back (refund).
 */

const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .describe('YYYY-MM-DD');
const amount = z
  .string()
  .regex(/^\d+(\.\d{1,2})?$/)
  .describe('Positive amount with a dot as decimal separator, e.g. "15432.10"');
const signedAmount = z
  .string()
  .regex(/^-?\d+(\.\d{1,2})?$/)
  .describe(
    'Amount with a dot as decimal separator, negative allowed, e.g. "-120.50"',
  );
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
    .describe(
      'The card the line was charged to, as labelled on the Statement (e.g. "NX Visa"); null if not shown',
    ),
  cardLastFour: lastFour
    .nullable()
    .describe('Last four digits of that card, if shown'),
  cardholderName: z
    .string()
    .nullable()
    .describe(
      'The cardholder whose section lists the line ("Consumos de <name>"); null if not shown',
    ),
  date: isoDate
    .nullable()
    .describe('Purchase date (for installments, the original purchase date)'),
  rawMerchant: z.string().describe('Merchant text exactly as printed'),
  merchantName: z
    .string()
    .describe('Human-friendly merchant name, e.g. "Zapatería Luis"'),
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
  label: z
    .string()
    .describe(
      'Card product as labelled on the Statement, e.g. "Visa Gold", "Naranja X", "NX Visa"',
    ),
  network: z
    .string()
    .nullable()
    .describe(
      'Card network: "Visa", "Mastercard", "American Express"…; null if unknown',
    ),
  lastFour: lastFour.nullable().describe('Last four digits, only when printed'),
  cardholderName: z.string(),
  additional: z.boolean().describe('True for an additional (extension) card'),
});

const currencyTotalsSchema = z
  .object({
    balanceDue: signedAmount
      .nullable()
      .describe('"Saldo actual" / "total a pagar"'),
    previousBalance: signedAmount.nullable().describe('"Saldo anterior"'),
    payments: signedAmount
      .nullable()
      .describe(
        'Net payments and adjustments that reduced the balance this period, as a positive figure',
      ),
    periodCharges: signedAmount
      .nullable()
      .describe(
        "This period's charges minus credits, only when the Statement prints that subtotal",
      ),
  })
  .nullable();

export const upcomingInstallmentMonthSchema = z.object({
  month: z
    .string()
    .regex(/^\d{4}-\d{2}$/)
    .describe('YYYY-MM'),
  ARS: amount.nullable(),
  USD: amount.nullable(),
  includesLaterMonths: z
    .boolean()
    .describe('True when this figure groups this month and all later ones'),
});

export const statementExtractionSchema = z.object({
  isStatement: z
    .boolean()
    .describe('False when the file is not a credit card Statement'),
  mixedScreenshots: z
    .boolean()
    .describe('True when the images belong to different Statements'),
  statement: z
    .object({
      issuer: z
        .string()
        .describe('Short issuer name, e.g. "Galicia", "Naranja X"'),
      accountSuffix: z
        .string()
        .nullable()
        .describe(
          'Last 4 digits of the account number; null when none is printed',
        ),
      closingDate: isoDate,
      dueDate: isoDate,
      totals: z.object({
        ARS: currencyTotalsSchema,
        USD: currencyTotalsSchema,
      }),
    })
    .nullable(),
  cards: z.array(extractedCardSchema),
  lines: z.array(extractedLineSchema),
  upcomingInstallmentTotals: z
    .array(upcomingInstallmentMonthSchema)
    .nullable()
    .describe(
      'The "cuotas a vencer" section as printed, per month; null when absent',
    ),
});

export type StatementExtraction = z.infer<typeof statementExtractionSchema>;
export type ExtractedStatement = NonNullable<StatementExtraction['statement']>;
export type ExtractedLine = z.infer<typeof extractedLineSchema>;
export type ExtractedCard = z.infer<typeof extractedCardSchema>;
export type ExtractedLineKind = ExtractedLine['kind'];

/** JSON Schema handed to Claude's structured output (`output_config.format`). */
type JsonSchema = Record<string, unknown>;

/** The full JSON Schema of the extraction, nullable fields included. */
function fullJsonSchema(): JsonSchema {
  const { $schema: _ignored, ...schema } = z.toJSONSchema(
    statementExtractionSchema,
    {
      target: 'draft-2020-12',
    },
  );
  return schema;
}

/**
 * The schema sent to the API as `output_config.format`. Structured outputs
 * compile at most 16 union-typed parameters, and every nullable field is a
 * union (`T | null`), so nullable fields are sent as plain optional ones:
 * Claude omits what the Statement doesn't show, and `restoreOmittedNulls`
 * turns those omissions back into nulls before the full Zod schema
 * validates the response.
 */
export function statementExtractionJsonSchema(): JsonSchema {
  return withoutUnsupportedKeywords(
    optionalInsteadOfNullable(fullJsonSchema()),
  ) as JsonSchema;
}

/** The non-null branch of a nullable schema, or null when `schema` isn't nullable. */
function nonNullBranch(schema: JsonSchema): JsonSchema | null {
  if (Array.isArray(schema.anyOf)) {
    const branches = schema.anyOf as JsonSchema[];
    const rest = branches.filter((branch) => branch.type !== 'null');
    if (rest.length === branches.length - 1 && rest.length === 1) {
      const { anyOf: _anyOf, ...outer } = schema;
      return { ...rest[0], ...outer };
    }
  }
  if (Array.isArray(schema.type) && schema.type.includes('null')) {
    const types = (schema.type as string[]).filter((type) => type !== 'null');
    return { ...schema, type: types.length === 1 ? types[0] : types };
  }
  return null;
}

function optionalInsteadOfNullable(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(optionalInsteadOfNullable);
  if (!node || typeof node !== 'object') return node;

  const schema = { ...(node as JsonSchema) };
  if (schema.properties && typeof schema.properties === 'object') {
    const properties: JsonSchema = {};
    const optional = new Set<string>();
    for (const [name, property] of Object.entries(
      schema.properties as JsonSchema,
    )) {
      const branch = nonNullBranch(property as JsonSchema);
      if (branch) optional.add(name);
      properties[name] = optionalInsteadOfNullable(branch ?? property);
    }
    schema.properties = properties;
    if (Array.isArray(schema.required)) {
      schema.required = (schema.required as string[]).filter(
        (name) => !optional.has(name),
      );
    }
  }
  for (const key of ['items', 'anyOf', 'allOf', '$defs']) {
    if (key in schema && key !== 'properties')
      schema[key] = optionalInsteadOfNullable(schema[key]);
  }
  return schema;
}

/**
 * Fills in, as null, every nullable field Claude omitted (see
 * `statementExtractionJsonSchema`), so the full schema can validate the
 * response. Values Claude did send are left untouched.
 */
export function restoreOmittedNulls(data: unknown): unknown {
  return restore(data, fullJsonSchema());
}

function restore(data: unknown, schema: JsonSchema): unknown {
  const shape = nonNullBranch(schema) ?? schema;
  if (Array.isArray(data)) {
    const items = shape.items as JsonSchema | undefined;
    return items ? data.map((item) => restore(item, items)) : data;
  }
  if (!data || typeof data !== 'object' || !shape.properties) return data;

  const object = { ...(data as JsonSchema) };
  for (const [name, property] of Object.entries(
    shape.properties as JsonSchema,
  )) {
    const propertySchema = property as JsonSchema;
    if (!(name in object)) {
      if (nonNullBranch(propertySchema)) object[name] = null;
    } else {
      object[name] = restore(object[name], propertySchema);
    }
  }
  return object;
}

/**
 * Structured outputs reject numeric and string-length constraints (e.g. the
 * safe-integer bounds Zod emits for `.int()`), so they are dropped from the
 * schema sent to the API. The Zod schema still enforces them when the
 * response is parsed.
 */
const UNSUPPORTED_KEYWORDS = new Set([
  'minimum',
  'maximum',
  'exclusiveMinimum',
  'exclusiveMaximum',
  'multipleOf',
  'minLength',
  'maxLength',
]);

/** `inPropertyMap` marks a `properties` object, whose keys are field names, not keywords. */
function withoutUnsupportedKeywords(
  node: unknown,
  inPropertyMap = false,
): unknown {
  if (Array.isArray(node))
    return node.map((item) => withoutUnsupportedKeywords(item));
  if (node && typeof node === 'object') {
    return Object.fromEntries(
      Object.entries(node)
        .filter(([key]) => inPropertyMap || !UNSUPPORTED_KEYWORDS.has(key))
        .map(([key, value]) => [
          key,
          withoutUnsupportedKeywords(
            value,
            !inPropertyMap && key === 'properties',
          ),
        ]),
    );
  }
  return node;
}
