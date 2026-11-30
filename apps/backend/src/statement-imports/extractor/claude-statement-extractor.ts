import Anthropic from '@anthropic-ai/sdk';
import type {
  BetaMessage,
  BetaMessageStreamParams,
} from '@anthropic-ai/sdk/resources/beta/messages/messages';
import {
  statementExtractionJsonSchema,
  restoreOmittedNulls,
  statementExtractionSchema,
} from './statement-extraction.schema.js';
import type { StatementExtraction } from './statement-extraction.schema.js';
import {
  StatementExtractionError,
  type CatalogCategory,
  type ExtractionInput,
  type StatementExtractor,
} from './statement-extractor.js';

const MODEL = 'claude-opus-5-5';
const MAX_TOKENS = 64000;
const FALLBACK_BETA = 'server-side-fallback-2026-07-01';

const INSTRUCTIONS = `You read Argentine credit card Statements ("resúmenes de tarjeta") for Minta, a household expense tracker, and return every line as structured data.

Rules:
- If the file is not a credit card Statement (a bank account statement, a receipt, a payment app screenshot, anything else), set isStatement to false and leave statement null and the lists empty.
- If the images clearly belong to more than one Statement, set mixedScreenshots to true.
- statement.issuer is the short name people use for the issuer ("Galicia", "Santander", "Naranja X", "BBVA", "Provincia"). accountSuffix is the last 4 digits of the account number ("cuenta", "N de cuenta"); null when no account number is printed (a "resumen Nº" is not an account number).
- Dates are YYYY-MM-DD. Statements print them as "13-Oct-26", "03/06/26", "28.08.26" or "05 Nov 26" (day first, two-digit year). When a date has no year (e.g. "cerró el 27/10"), infer it from the due date.
- statement.totals, per currency (null when the Statement has nothing in that currency):
  - balanceDue: "saldo actual" / "total a pagar".
  - previousBalance: "saldo anterior".
  - payments: the payments and adjustments of this period that reduced the balance, as a positive figure.
  - periodCharges: only when the Statement prints this period's charges as a subtotal; otherwise null. Never compute it yourself.
- cards lists every card that appears. label is the card product as printed ("Visa Gold", "Naranja X", "NX Visa"); lastFour only when the digits are printed (often they appear only next to a cardholder's total, "Tarjeta 4485 Total Consumos de …"). additional is true for extension cards ("adicional").
- lines lists every movement of the period, one entry per printed line, in order. Decide the kind from what the line is, not from the section it sits in:
  - PURCHASE: a single-payment purchase, including automatic debits ("Deb.Aut."). A plan column showing "01" means a single payment.
  - INSTALLMENT: a purchase paid in installments ("C.02/06", "Cuota 03/04", "05/06" in a plan column); set installmentNumber and installmentCount, and date to the original purchase date.
  - TAX: taxes and perceptions (IVA, percepción RG 5617 / RG 4240, IIBB, impuesto de sellos), even inside the purchases table.
  - INTEREST: financing or late interest.
  - FEE: card fees and charges (comisión, mantenimiento de cuenta, renovación, seguro).
  - PAYMENT: payments made to the card ("SU PAGO EN PESOS", "PAGO VENCIMIENTO EN DOLARES").
  - REFUND: refunds, reversals, credits and bonuses ("CRED AL CLIENTE").
  - ADJUSTMENT: balance movements that are neither spending nor payments, such as "TRANSFERENCIA DEUDA" (a previous USD balance converted to pesos).
- Line amounts are always positive, with a dot as decimal separator; the kind says the direction. Negatives can be printed with a leading or a trailing minus ("737.000,00-"). Amounts in the dollars column (U$S, USD) are USD, everything else ARS. Never convert currencies.
- cardLabel and cardLastFour say which card the line was charged to when the Statement shows it (a TARJETA column, a per-card section); otherwise null. cardholderName is the cardholder whose section lists the line ("Consumos de <name>"); null when the Statement doesn't group lines by person.
- rawMerchant is the merchant text exactly as printed. merchantName is how a person would write that merchant, without payment gateways, reference codes or installment markers ("MERPAGO*ZAPATERIALUIS C.02/03" → "Zapatería Luis").
- category: pick the single best fitting category from the catalog below, by id and source. Use only ids from the catalog; never invent one. Taxes usually fit "Impuestos y percepciones", interest "Intereses de tarjeta", card fees "Comisiones bancarias". When nothing clearly fits, pick "Otros" and set confident to false. confident is true only when you are sure of the category. PAYMENT, REFUND and ADJUSTMENT lines get a null category.
- upcomingInstallmentTotals is the "cuotas a vencer" / "cuotas futuras" section exactly as printed, one entry per month (zeros included); when the Statement groups the remaining months in one figure ("agrupados desde Junio/27"), that entry has includesLaterMonths true. null when the Statement has no such section.`;

function catalogLine(category: CatalogCategory): string {
  return category.group
    ? `- ${category.source} ${category.id}: ${category.name} (${category.group})`
    : `- ${category.source} ${category.id}: ${category.name}`;
}

function systemPrompt(
  catalog: CatalogCategory[],
): BetaMessageStreamParams['system'] {
  const systemCategories = catalog.filter(
    (category) => category.source === 'SYSTEM',
  );
  const householdCategories = catalog.filter(
    (category) => category.source === 'HOUSEHOLD',
  );

  // The instructions and the System Category catalog are identical for every
  // Household, so they form the cached prefix. Household Categories vary per
  // Household and go after the breakpoint.
  const blocks: Exclude<BetaMessageStreamParams['system'], string | undefined> =
    [
      {
        type: 'text',
        text: `${INSTRUCTIONS}\n\nCategory catalog:\n${systemCategories.map(catalogLine).join('\n')}`,
        cache_control: { type: 'ephemeral' },
      },
    ];
  if (householdCategories.length > 0) {
    blocks.push({
      type: 'text',
      text: `This household's own categories (also valid choices):\n${householdCategories.map(catalogLine).join('\n')}`,
    });
  }
  return blocks;
}

function statementContent(input: ExtractionInput) {
  const { source } = input;
  const files =
    source.kind === 'PDF'
      ? [
          {
            type: 'document' as const,
            source: {
              type: 'base64' as const,
              media_type: 'application/pdf' as const,
              data: source.data.toString('base64'),
            },
          },
        ]
      : source.images.map((image) => ({
          type: 'image' as const,
          source: {
            type: 'base64' as const,
            media_type: image.mediaType,
            data: image.data.toString('base64'),
          },
        }));

  const instruction =
    source.kind === 'PDF'
      ? 'Extract this Statement.'
      : `These ${source.images.length} screenshots should be one Statement. Extract it.`;

  return [...files, { type: 'text' as const, text: instruction }];
}

/**
 * The Messages API request for one extraction. Pure, so it is unit-tested
 * without network calls.
 */
export function buildExtractionRequest(
  input: ExtractionInput,
): BetaMessageStreamParams {
  return {
    model: MODEL,
    max_tokens: MAX_TOKENS,
    betas: [FALLBACK_BETA],
    // On a safety-classifier decline, the API re-runs the request on
    // Anthropic's recommended fallback model instead of refusing.
    fallbacks: 'default',
    thinking: { type: 'adaptive' },
    output_config: {
      effort: 'high',
      format: { type: 'json_schema', schema: statementExtractionJsonSchema() },
    },
    system: systemPrompt(input.catalog),
    messages: [{ role: 'user', content: statementContent(input) }],
  };
}

/**
 * Production Statement Extractor: Claude through the official SDK, streamed
 * (long Statements produce long outputs) and read from the final message.
 * The API key comes from the server's `ANTHROPIC_API_KEY`, never the client.
 */
export interface ClaudeStatementExtractorOptions {
  /**
   * Sees every final API message before it is parsed, refusals and
   * truncations included. The extraction eval uses it to price each run
   * from `usage`.
   */
  onMessage?: (message: BetaMessage) => void;
}

export class ClaudeStatementExtractor implements StatementExtractor {
  private client: Anthropic | null = null;

  constructor(private readonly options: ClaudeStatementExtractorOptions = {}) {}

  /** Created on first use, so the app boots without a key (tests, fake mode). */
  private anthropic(): Anthropic {
    this.client ??= new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
    return this.client;
  }

  async extract(input: ExtractionInput): Promise<StatementExtraction> {
    let message;
    try {
      message = await this.anthropic()
        .beta.messages.stream(buildExtractionRequest(input))
        .finalMessage();
    } catch (error) {
      throw new StatementExtractionError('The Claude API request failed.', {
        cause: error,
      });
    }
    this.options.onMessage?.(message);

    if (message.stop_reason === 'refusal') {
      throw new StatementExtractionError(
        `Claude declined to read the Statement (${message.stop_details?.category ?? 'no category'}).`,
      );
    }
    if (message.stop_reason === 'max_tokens') {
      throw new StatementExtractionError(
        'The extraction was cut off at max_tokens.',
      );
    }

    const text = message.content
      .filter((block) => block.type === 'text')
      .map((block) => block.text)
      .join('');

    try {
      return statementExtractionSchema.parse(
        restoreOmittedNulls(JSON.parse(text)),
      );
    } catch (error) {
      throw new StatementExtractionError(
        'The extraction did not match the schema.',
        { cause: error },
      );
    }
  }
}
