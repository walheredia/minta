import type {
  ExtractedLine,
  StatementExtraction,
} from '../statement-extraction.schema.js';
import { INSTALLMENT_FIXTURES } from './installments.js';

/**
 * Hand-written extractions for the fake Statement Extractor. They reproduce
 * the shapes of real Argentine Statements (see the statement-import spec)
 * with synthetic names and numbers.
 *
 * Categories are written by name, since ids differ per database; the fake
 * resolves them against the catalog it receives. Later tickets add fixtures
 * here (installments, password-protected files, screenshots…).
 */
export type FixtureLine = Omit<ExtractedLine, 'category'> & { category: string | null };
export type StatementFixture =
  | (Omit<StatementExtraction, 'lines'> & { lines: FixtureLine[] })
  /** Makes the fake fail like the API would (error, refusal, bad output). */
  | { throws: string };

function line(overrides: Partial<FixtureLine> & Pick<FixtureLine, 'rawMerchant' | 'merchantName' | 'amount'>): FixtureLine {
  return {
    cardLabel: null,
    cardLastFour: null,
    cardholderName: null,
    date: null,
    currency: 'ARS',
    kind: 'PURCHASE',
    installmentNumber: null,
    installmentCount: null,
    category: null,
    confident: true,
    ...overrides,
  };
}

const noUpcoming = { upcomingInstallmentTotals: null };

/** A Macro Visa Statement with one titular card, used by the review fixtures. */
function reviewFixture(closingDate: string, dueDate: string, lines: FixtureLine[]): StatementFixture {
  const total = lines.reduce((sum, { amount }) => sum + Number(amount), 0).toFixed(2);
  return {
    isStatement: true,
    mixedScreenshots: false,
    statement: {
      issuer: 'Macro',
      accountSuffix: '5150',
      closingDate,
      dueDate,
      totals: {
        ARS: { balanceDue: total, previousBalance: '0.00', payments: '0.00', periodCharges: null },
        USD: null,
      },
    },
    cards: [{ label: 'Visa Signature', network: 'Visa', lastFour: '9876', cardholderName: 'LUCIA DIAZ', additional: false }],
    lines,
    ...noUpcoming,
  };
}

export const STATEMENT_FIXTURES: Record<string, StatementFixture> = {
  /**
   * A bank Visa with an account number and one titular card with its last
   * four. Purchases, a USD line, taxes, a fee, interest, a payment and a refund.
   */
  'visa-galicia-2026-11': {
    isStatement: true,
    mixedScreenshots: false,
    statement: {
      issuer: 'Galicia',
      accountSuffix: '4821',
      closingDate: '2026-11-28',
      dueDate: '2026-12-10',
      totals: {
        ARS: { balanceDue: '96800.50', previousBalance: '50000.00', payments: '50000.00', periodCharges: null },
        USD: { balanceDue: '1.99', previousBalance: '0.00', payments: '0.00', periodCharges: null },
      },
    },
    cards: [
      { label: 'Visa Gold', network: 'Visa', lastFour: '1234', cardholderName: 'ANA PEREZ', additional: false },
    ],
    lines: [
      line({
        date: '2026-11-03',
        rawMerchant: 'COTO SUC 045 00012345',
        merchantName: 'Coto',
        amount: '45200.00',
        category: 'Supermercado',
      }),
      line({
        date: '2026-11-08',
        rawMerchant: 'MERPAGO*ZAPATERIALUIS',
        merchantName: 'Zapatería Luis',
        amount: '38000.00',
        category: 'Calzado',
      }),
      line({
        date: '2026-11-12',
        rawMerchant: 'Google One A35536503USD 1,99',
        merchantName: 'Google One',
        amount: '1.99',
        currency: 'USD',
        category: 'Google One',
      }),
      line({
        date: '2026-11-15',
        rawMerchant: 'CRED AL CLIENTE - PROMO CA',
        merchantName: 'Crédito promoción',
        amount: '3000.00',
        kind: 'REFUND',
      }),
      line({
        date: '2026-11-05',
        rawMerchant: 'SU PAGO EN PESOS',
        merchantName: 'Pago',
        amount: '50000.00',
        kind: 'PAYMENT',
      }),
      line({
        date: null,
        rawMerchant: 'IMPUESTO DE SELLOS $',
        merchantName: 'Impuesto de sellos',
        amount: '850.50',
        kind: 'TAX',
        category: 'Impuestos y percepciones',
      }),
      line({
        date: '2026-11-28',
        rawMerchant: 'COMISION CUENTA FULL',
        merchantName: 'Comisión cuenta',
        amount: '12000.00',
        kind: 'FEE',
        category: 'Comisiones bancarias',
      }),
      line({
        date: null,
        rawMerchant: 'INTERESES FINANCIACION $',
        merchantName: 'Intereses de financiación',
        amount: '3750.00',
        kind: 'INTEREST',
        category: 'Intereses de tarjeta',
      }),
    ],
    ...noUpcoming,
  },

  /**
   * Naranja X's unified Statement: no account number, two Cards of the same
   * titular told apart by product label (no last four digits).
   */
  'naranja-x-unified-2026-10': {
    isStatement: true,
    mixedScreenshots: false,
    statement: {
      issuer: 'Naranja X',
      accountSuffix: null,
      closingDate: '2026-10-27',
      dueDate: '2026-11-10',
      totals: {
        ARS: { balanceDue: '30500.00', previousBalance: '10000.00', payments: '10000.00', periodCharges: null },
        USD: { balanceDue: '0.99', previousBalance: null, payments: null, periodCharges: null },
      },
    },
    cards: [
      { label: 'Naranja X', network: null, lastFour: null, cardholderName: 'JUAN GOMEZ', additional: false },
      { label: 'NX Visa', network: 'Visa', lastFour: null, cardholderName: 'JUAN GOMEZ', additional: false },
    ],
    lines: [
      line({
        cardLabel: 'Naranja X',
        date: '2026-10-04',
        rawMerchant: 'GRIMOLDI SN 01',
        merchantName: 'Grimoldi',
        amount: '20500.00',
        category: 'Calzado',
      }),
      line({
        cardLabel: 'NX Visa',
        date: '2026-10-09',
        rawMerchant: 'APPLE.COM/BILL MKX85MBL8GA0',
        merchantName: 'Apple',
        amount: '0.99',
        currency: 'USD',
        category: 'Apple Music/iCloud',
      }),
      line({
        cardLabel: 'NX Visa',
        date: '2026-10-11',
        rawMerchant: 'MERPAGO DOMUMSMART',
        merchantName: 'Domum Smart',
        amount: '10000.00',
        category: 'Electrónica',
      }),
      line({
        rawMerchant: 'PAGO EN PESOS',
        merchantName: 'Pago',
        date: '2026-10-08',
        amount: '10000.00',
        kind: 'PAYMENT',
      }),
    ],
    ...noUpcoming,
  },

  /**
   * A Visa whose purchases are listed in one section per cardholder
   * ("Consumos <name>"), with no last four digits anywhere, and a debt
   * transfer adjustment.
   */
  'bbva-two-cardholders-2026-10': {
    isStatement: true,
    mixedScreenshots: false,
    statement: {
      issuer: 'BBVA',
      accountSuffix: '7702',
      closingDate: '2026-10-29',
      dueDate: '2026-11-11',
      totals: {
        // The debt transfer adds 1540 to the balance on top of the 27000 of purchases.
        ARS: { balanceDue: '28540.00', previousBalance: '0.00', payments: '0.00', periodCharges: null },
        USD: null,
      },
    },
    cards: [
      { label: 'Visa Gold', network: 'Visa', lastFour: null, cardholderName: 'MARIA LOPEZ', additional: false },
      { label: 'Visa Gold', network: 'Visa', lastFour: null, cardholderName: 'PEDRO LOPEZ', additional: true },
    ],
    lines: [
      line({
        cardholderName: 'MARIA LOPEZ',
        date: '2026-10-02',
        rawMerchant: 'FARMACITY 0123',
        merchantName: 'Farmacity',
        amount: '15000.00',
        category: 'Farmacia',
      }),
      line({
        cardholderName: 'PEDRO LOPEZ',
        date: '2026-10-06',
        rawMerchant: 'YPF 00123456',
        merchantName: 'YPF',
        amount: '12000.00',
        category: 'Combustible',
      }),
      line({
        date: '2026-10-01',
        rawMerchant: 'TRANSFERENCIA DEUDA 1,00 TC1540,000',
        merchantName: 'Transferencia de deuda',
        amount: '1540.00',
        kind: 'ADJUSTMENT',
      }),
    ],
    ...noUpcoming,
  },

  /**
   * A Statement where Claude is unsure about some Merchants: three
   * MercadoLibre purchases and a kiosk land on "Otros" with
   * `confident: false`, so the import ends ready for review.
   */
  'review-visa-macro-2026-11': reviewFixture('2026-11-25', '2026-12-07', [
    line({
      date: '2026-11-02',
      rawMerchant: 'MERPAGO*MERCADOLIBRE 00012345',
      merchantName: 'MercadoLibre',
      amount: '25000.00',
      category: 'Otros',
      confident: false,
    }),
    line({
      date: '2026-11-09',
      rawMerchant: 'MERPAGO*MERCADOLIBRE 00067890',
      merchantName: 'MercadoLibre',
      amount: '12000.00',
      category: 'Otros',
      confident: false,
    }),
    line({
      date: '2026-11-16',
      rawMerchant: 'MERPAGO*MERCADOLIBRE',
      merchantName: 'MercadoLibre',
      amount: '8000.00',
      category: 'Otros',
      confident: false,
    }),
    line({
      date: '2026-11-04',
      rawMerchant: 'KIOSCO EL PATO 000123',
      merchantName: 'Kiosco El Pato',
      amount: '3500.00',
      category: 'Otros',
      confident: false,
    }),
    line({
      date: '2026-11-06',
      rawMerchant: 'COTO SUC 045 00012345',
      merchantName: 'Coto',
      amount: '40000.00',
      category: 'Supermercado',
    }),
  ]),

  /**
   * The next month of the same card: the same unsure Merchants again, to
   * check that what the Household taught Minta is applied.
   */
  'review-visa-macro-2026-12': reviewFixture('2026-12-26', '2027-01-08', [
    line({
      date: '2026-12-03',
      rawMerchant: 'MERPAGO*MERCADOLIBRE 00099999',
      merchantName: 'MercadoLibre',
      amount: '30000.00',
      category: 'Otros',
      confident: false,
    }),
    line({
      date: '2026-12-05',
      rawMerchant: 'KIOSCO EL PATO 000456',
      merchantName: 'Kiosco El Pato',
      amount: '2500.00',
      category: 'Otros',
      confident: false,
    }),
  ]),

  /**
   * A Statement Claude is sure about, for the possible duplicates of
   * hand-entered Expenses (ticket 07): nothing is pending, so only
   * duplicate candidates can keep it in review.
   */
  'duplicates-visa-macro-2026-10': reviewFixture('2026-10-25', '2026-11-07', [
    line({
      date: '2026-10-06',
      rawMerchant: 'COTO SUC 045 00012345',
      merchantName: 'Coto',
      amount: '40000.00',
      category: 'Supermercado',
    }),
    line({
      date: '2026-10-12',
      rawMerchant: 'YPF ESTACION 0021',
      merchantName: 'YPF',
      amount: '30000.00',
      category: 'Combustible',
    }),
  ]),

  /**
   * The Galicia account's next Statement, read with lines missing: its lines
   * don't add up to what it declares. ARS prints its period charges itself;
   * USD's come from balance due - previous balance + payments.
   */
  'visa-galicia-2026-12-short': {
    isStatement: true,
    mixedScreenshots: false,
    statement: {
      issuer: 'Galicia',
      accountSuffix: '4821',
      closingDate: '2026-12-28',
      dueDate: '2027-01-11',
      totals: {
        ARS: { balanceDue: '61000.00', previousBalance: '96800.50', payments: '96800.50', periodCharges: '61000.00' },
        USD: { balanceDue: '5.00', previousBalance: '1.99', payments: '1.99', periodCharges: null },
      },
    },
    cards: [
      { label: 'Visa Gold', network: 'Visa', lastFour: '1234', cardholderName: 'ANA PEREZ', additional: false },
    ],
    lines: [
      line({
        date: '2026-12-04',
        rawMerchant: 'COTO SUC 045 00012399',
        merchantName: 'Coto',
        amount: '60000.00',
        category: 'Supermercado',
      }),
      line({
        date: '2026-12-12',
        rawMerchant: 'Google One A35536503USD 4,99',
        merchantName: 'Google One',
        amount: '4.99',
        currency: 'USD',
        category: 'Google One',
      }),
    ],
    ...noUpcoming,
  },

  /** A file that is not a card Statement (e.g. a bank account statement). */
  'not-a-statement': {
    isStatement: false,
    mixedScreenshots: false,
    statement: null,
    cards: [],
    lines: [],
    ...noUpcoming,
  },

  /** Screenshots that belong to different Statements. */
  'mixed-screenshots': {
    isStatement: true,
    mixedScreenshots: true,
    statement: null,
    cards: [],
    lines: [],
    ...noUpcoming,
  },

  /** The extractor fails (API down, refusal, invalid output). */
  'extractor-error': { throws: 'The Claude API request failed.' },

  ...INSTALLMENT_FIXTURES,
};
