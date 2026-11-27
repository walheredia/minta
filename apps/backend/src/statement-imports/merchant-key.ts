/**
 * Merchant normalization: turns the raw merchant text printed on a Statement
 * Line into the Merchant key that groups lines for review and Merchant Rules.
 *
 * Pure and table-tested (merchant-key.spec.ts). Add gateways here as real
 * Statements show them.
 */

/** Payment gateways that prefix the real Merchant ("MERPAGO*MCDONALDS"). */
const PAYMENT_GATEWAYS = [
  'MERCADOPAGO',
  'MERPAGO',
  'MP',
  'PEDIDOSYA',
  'DLOCAL',
  'DLO',
  'PAYU',
  'PAYPAL',
  'GOOGLE',
  'SQ',
];

/**
 * Gateways with a distinctive name, which Statements also print with a plain
 * space ("MERPAGO DOMUMSMART"). Short ones ("MP", "SQ") need the `*`, since
 * without it they could be part of a real name.
 */
const SPACE_SEPARATED_GATEWAYS = ['MERCADOPAGO', 'MERPAGO', 'PEDIDOSYA', 'DLOCAL'];

const GATEWAY_PREFIX = new RegExp(
  `^(?:(?:${PAYMENT_GATEWAYS.join('|')})\\s*\\*\\s*|(?:${SPACE_SEPARATED_GATEWAYS.join('|')})\\s+)`,
);

/** A gateway name alone, with or without `*`, and nothing else. */
const BARE_GATEWAY = new RegExp(`^(?:${PAYMENT_GATEWAYS.join('|')})\\s*\\*?$`);

/**
 * Trailing tokens that are not part of the Merchant's name, removed one at a
 * time from the end:
 * - installment markers: "C.02/03", "CUOTA 02/03", "02/03";
 * - inline foreign amounts: "USD 1,99", "1,99";
 * - reference and terminal numbers: "4419", "#1234", "00123456", and the
 *   zero-padded plan code "01" (short numbers like "SPORT 78" stay);
 * - alphanumeric references that change every month: "P1OIMC1A", "A35536503USD";
 * - the "SN" (sin número) filler.
 */
const TRAILING_NOISE = new RegExp(
  '(?:\\s+|^)(?:' +
    [
      'CUOTA\\s+\\d{1,2}/\\d{1,2}',
      'C\\.?\\s?\\d{1,2}/\\d{1,2}',
      '\\d{1,2}/\\d{1,2}',
      'USD\\s+\\d+(?:[.,]\\d{1,2})?',
      '\\d+,\\d{2}',
      '#\\d+',
      '\\d{4,}',
      '0\\d+',
      '(?=[A-Z0-9]*\\d)(?=[A-Z0-9]*[A-Z])[A-Z0-9]{6,}',
      'SN',
    ].join('|') +
    ')$',
);

function stripAccents(text: string): string {
  return text.normalize('NFD').replace(/\p{Diacritic}/gu, '');
}

/**
 * The Merchant key for a raw merchant text, or `null` when nothing
 * identifying is left (a bare gateway, a lone reference number). A line
 * without a key never gets a Merchant Rule.
 */
export function merchantKeyOf(rawMerchant: string): string | null {
  let text = stripAccents(rawMerchant).toUpperCase().replace(/\s+/g, ' ').trim();

  if (BARE_GATEWAY.test(text)) return null;

  // Gateways can be nested ("PAYU*AR*UBER"): strip prefixes, then any
  // two-letter country segment a gateway inserts.
  let previous: string;
  do {
    previous = text;
    text = text.replace(GATEWAY_PREFIX, '').replace(/^[A-Z]{2}\s*\*\s*/, '');
  } while (text !== previous);

  do {
    previous = text;
    text = text.replace(TRAILING_NOISE, '').trim();
  } while (text !== previous && text !== '');

  text = text.replace(/[\s*-]+$/, '').trim();
  return text === '' ? null : text;
}
