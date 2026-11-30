import type {
  ExtractedLine,
  StatementExtraction,
} from '../../src/statement-imports/extractor/statement-extraction.schema.js';
import type { CatalogCategory } from '../../src/statement-imports/extractor/statement-extractor.js';
import { costOf } from './cost.js';
import { evalCatalog } from './samples.js';
import {
  addScores,
  METRIC_NAMES,
  sameCardholderLenient,
  sameMerchantLenient,
  scoreExtraction,
  SOFT_METRIC_NAMES,
  type Ratio,
} from './score.js';

const catalog: CatalogCategory[] = [
  {
    id: 'sys-super',
    name: 'Supermercado',
    source: 'SYSTEM',
    group: 'Alimentación',
  },
];

function line(
  overrides: Partial<ExtractedLine> &
    Pick<ExtractedLine, 'rawMerchant' | 'amount'>,
): ExtractedLine {
  return {
    cardLabel: null,
    cardLastFour: null,
    cardholderName: 'ANA PEREZ',
    date: '2026-10-03',
    merchantName: overrides.rawMerchant,
    currency: 'ARS',
    kind: 'PURCHASE',
    installmentNumber: null,
    installmentCount: null,
    category: { source: 'SYSTEM', id: 'sys-super' },
    confident: true,
    ...overrides,
  };
}

/** A synthetic two-card Statement in the shape of the real ones. */
const expected: StatementExtraction = {
  isStatement: true,
  mixedScreenshots: false,
  statement: {
    issuer: 'Naranja X',
    accountSuffix: null,
    closingDate: '2026-10-27',
    dueDate: '2026-11-10',
    totals: {
      ARS: {
        balanceDue: '70000.00',
        previousBalance: '1000.00',
        payments: '1000.00',
        periodCharges: null,
      },
      USD: {
        balanceDue: '6.83',
        previousBalance: null,
        payments: null,
        periodCharges: null,
      },
    },
  },
  cards: [
    {
      label: 'Naranja X',
      network: 'Naranja',
      lastFour: null,
      cardholderName: 'ANA PEREZ',
      additional: false,
    },
    {
      label: 'NX Visa',
      network: 'Visa',
      lastFour: null,
      cardholderName: 'ANA PEREZ',
      additional: false,
    },
  ],
  lines: [
    line({
      rawMerchant: 'COTO SUC 045',
      amount: '45000.00',
      cardLabel: 'Naranja X',
    }),
    line({
      rawMerchant: 'SPORT 78',
      amount: '25000.00',
      kind: 'INSTALLMENT',
      installmentNumber: 5,
      installmentCount: 6,
      date: '2026-06-03',
      cardLabel: 'Naranja X',
    }),
    line({
      rawMerchant: 'GOOGLE *YOUTUBEP P1OIMC1A',
      amount: '6.83',
      currency: 'USD',
      cardLabel: 'NX Visa',
    }),
    line({
      rawMerchant: 'PAGO EN PESOS',
      amount: '1000.00',
      kind: 'PAYMENT',
      cardholderName: null,
      category: null,
    }),
  ],
  upcomingInstallmentTotals: [
    {
      month: '2026-12',
      ARS: '25000.00',
      USD: null,
      includesLaterMonths: false,
    },
    { month: '2027-01', ARS: '25000.00', USD: null, includesLaterMonths: true },
  ],
};

const empty: StatementExtraction = {
  isStatement: false,
  mixedScreenshots: false,
  statement: null,
  cards: [],
  lines: [],
  upcomingInstallmentTotals: null,
};

function rate({ hits, total }: Ratio): number {
  return total === 0 ? Number.NaN : hits / total;
}

describe('scoreExtraction', () => {
  it('scores the expected extraction itself as perfect (oracle)', () => {
    const score = scoreExtraction(expected, structuredClone(expected), catalog);

    for (const name of [...METRIC_NAMES, ...SOFT_METRIC_NAMES]) {
      if (score[name].total > 0)
        expect([name, rate(score[name])]).toEqual([name, 1]);
    }
    expect(score.recall).toEqual({ hits: 4, total: 4 });
    expect(score.installments).toEqual({ hits: 1, total: 1 });
    expect(score.differences).toEqual([]);
  });

  it('scores an empty extraction as zero (null)', () => {
    const score = scoreExtraction(expected, empty, catalog);

    expect(score.recall).toEqual({ hits: 0, total: 4 });
    expect(score.precision).toEqual({ hits: 0, total: 0 });
    expect(rate(score.header)).toBe(0);
    expect(rate(score.declaredTotals)).toBe(0);
    expect(rate(score.totalsCheck)).toBe(0);
    expect(rate(score.upcoming)).toBe(0);
  });

  it('pairs lines with a wrong amount, kind or installment and counts each error once', () => {
    const extracted = structuredClone(expected);
    extracted.lines[0].amount = '4500.00'; // a dropped digit
    extracted.lines[1] = {
      ...extracted.lines[1],
      rawMerchant: 'SPORT 78 05/06',
      installmentNumber: 1,
    };
    extracted.lines[2].currency = 'ARS';

    const score = scoreExtraction(expected, extracted, catalog);

    expect(score.recall).toEqual({ hits: 4, total: 4 });
    expect(score.precision).toEqual({ hits: 4, total: 4 });
    expect(score.amount).toEqual({ hits: 3, total: 4 });
    expect(score.currency).toEqual({ hits: 3, total: 4 });
    expect(score.installments).toEqual({ hits: 0, total: 1 });
    expect(score.totalsByCurrency.ARS.pass).toBe(false);
    expect(score.totalsByCurrency.USD).toEqual({
      expected: '6.83',
      extracted: '0.00',
      pass: false,
    });
    expect(score.differences).toContain(
      'amount: COTO SUC 045 (ARS 45000.00) → 4500.00',
    );
  });

  it('counts missing and invented lines against recall and precision', () => {
    const extracted = structuredClone(expected);
    extracted.lines.splice(3, 1);
    extracted.lines.push(
      line({ rawMerchant: 'SALDO ANTERIOR', amount: '1000.00', date: null }),
    );

    const score = scoreExtraction(expected, extracted, catalog);

    expect(score.recall).toEqual({ hits: 3, total: 4 });
    expect(score.precision).toEqual({ hits: 3, total: 4 });
    expect(score.differences).toContain(
      'missing line: 2026-10-03 PAGO EN PESOS ARS 1000.00 PAYMENT',
    );
    expect(score.differences).toContain(
      'extra line: s/f SALDO ANTERIOR ARS 1000.00 PURCHASE',
    );
  });

  it('attributes Cards like the import pipeline: a label suffices, a missing one only on one-card Statements', () => {
    const extracted = structuredClone(expected);
    extracted.cards[1].label = 'NX VISA';
    extracted.lines[2].cardLabel = 'NX VISA';
    extracted.lines[0].cardLabel = null; // two Cards: no longer attributable

    const score = scoreExtraction(expected, extracted, catalog);

    expect(score.card).toEqual({ hits: 3, total: 4 });
    expect(score.differences).toContain(
      'card: COTO SUC 045 (ARS 45000.00) NARANJA X → null',
    );
  });

  it('scores Cardholders of carded lines, with a lenient variant for initials', () => {
    const extracted = structuredClone(expected);
    for (const extractedLine of extracted.lines) {
      if (extractedLine.cardholderName)
        extractedLine.cardholderName = 'A PEREZ';
    }

    const score = scoreExtraction(expected, extracted, catalog);

    expect(score.cardholder).toEqual({ hits: 0, total: 3 });
    expect(score.cardholderLenient).toEqual({ hits: 3, total: 3 });
  });

  it('accepts a printed short name for a full one, and the other way round, reporting the strict miss as soft', () => {
    const extracted = structuredClone(expected);
    extracted.lines[0].cardholderName = 'ANA MARIA PEREZ';
    extracted.lines[1].cardholderName = 'PEREZ';

    const score = scoreExtraction(expected, extracted, catalog);

    expect(score.cardholder).toEqual({ hits: 3, total: 3 });
    expect(score.cardholderExact).toEqual({ hits: 1, total: 3 });
  });

  it('scores the Cardholder of lines without a Card as soft only', () => {
    const extracted = structuredClone(expected);
    extracted.lines[3].cardholderName = 'JUAN GOMEZ'; // the payment: no Card

    const score = scoreExtraction(expected, extracted, catalog);

    expect(score.cardholder).toEqual({ hits: 3, total: 3 });
    expect(score.cardholderNoCard).toEqual({ hits: 0, total: 1 });
  });

  it('scores the card network as soft only, case-insensitively', () => {
    const extracted = structuredClone(expected);
    extracted.cards[0].network = null;
    extracted.cards[1].network = 'VISA';

    const score = scoreExtraction(expected, extracted, catalog);

    expect(score.cardNetwork).toEqual({ hits: 1, total: 2 });
    expect(score.header).toEqual({ hits: 5, total: 5 });
  });

  it('pairs and scores merchants leniently: a shorter or longer rawMerchant, a different merchantName', () => {
    const extracted = structuredClone(expected);
    extracted.lines[0] = {
      ...extracted.lines[0],
      rawMerchant: 'COTO',
      amount: '45100.00', // a wrong amount must not unpair it
      merchantName: 'Coto',
    };
    extracted.lines[2].merchantName = 'Spotify';

    const score = scoreExtraction(expected, extracted, catalog);

    expect(score.recall).toEqual({ hits: 4, total: 4 });
    expect(score.amount).toEqual({ hits: 3, total: 4 });
    expect(score.merchantName).toEqual({ hits: 3, total: 4 });
  });

  it('never scores confident, and scores categories only as catalog ids', () => {
    const extracted = structuredClone(expected);
    for (const extractedLine of extracted.lines) extractedLine.confident = false;

    const score = scoreExtraction(expected, extracted, catalog);

    for (const name of [...METRIC_NAMES, ...SOFT_METRIC_NAMES]) {
      if (score[name].total > 0)
        expect([name, rate(score[name])]).toEqual([name, 1]);
    }
  });

  it('scores aggregated "cuotas a vencer" months and marked ones as soft', () => {
    const extracted = structuredClone(expected);
    extracted.upcomingInstallmentTotals = [
      extracted.upcomingInstallmentTotals![0],
    ]; // missed the "a partir de" month

    const score = scoreExtraction(expected, extracted, catalog);

    expect(score.upcoming).toEqual({ hits: 1, total: 1 });
    expect(score.upcomingSoft).toEqual({ hits: 0, total: 1 });

    const marked = scoreExtraction(expected, extracted, catalog, {
      softUpcomingMonths: ['2026-12'],
    });
    expect(marked.upcoming).toEqual({ hits: 0, total: 0 });
    expect(marked.upcomingSoft).toEqual({ hits: 1, total: 2 });
  });

  it('skips declared totals the expected extraction leaves null', () => {
    const extracted = structuredClone(expected);
    extracted.statement!.totals.USD!.payments = '99.00';

    expect(
      scoreExtraction(expected, extracted, catalog).declaredTotals,
    ).toEqual({ hits: 4, total: 4 });
  });

  it('flags category ids outside the catalog', () => {
    const extracted = structuredClone(expected);
    extracted.lines[0].category = { source: 'SYSTEM', id: 'invented' };

    expect(
      scoreExtraction(expected, extracted, catalog).categoryInCatalog,
    ).toEqual({ hits: 2, total: 3 });
  });

  it('adds samples into an overall micro-average', () => {
    const perfect = scoreExtraction(
      expected,
      structuredClone(expected),
      catalog,
    );
    const nothing = scoreExtraction(expected, empty, catalog);

    expect(addScores([perfect, nothing]).recall).toEqual({ hits: 4, total: 8 });
  });
});

describe('sameMerchantLenient', () => {
  it.each([
    ['CRED AL CLIENTE - PROMO CA GRIMOLDI SN', 'GRIMOLDI SN', true],
    ['TRANSFERENCIA DEUDA 1,00 TC1540,000', 'TRANSFERENCIA DEUDA', true],
    ['Mercado Libre', 'MERCADOLIBRE', true],
    ['Zapatería Luis', 'ZAPATERIA LUIS', true],
    ['MERPAGO*MELI', 'MERPAGO*MERCADOLIBRE', false],
    ['COTO SUC 045', 'SPORT 78', false],
  ])('%s ~ %s is %s', (a, b, same) => {
    expect(sameMerchantLenient(a, b)).toBe(same);
  });
});

describe('sameCardholderLenient', () => {
  it.each([
    ['M LOPEZ', 'LOPEZ,MARIA JOSEFINA', true],
    ['Juan C Gomez', 'JUAN CARLOS GOMEZ', true],
    ['ANA PEREZ', 'JUAN PEREZ', false],
    [null, null, true],
    ['ANA PEREZ', null, false],
  ])('%s ~ %s is %s', (a, b, same) => {
    expect(sameCardholderLenient(a, b)).toBe(same);
  });
});

describe('costOf', () => {
  it('prices input, cache writes, cache reads and output at the model rates', () => {
    const cost = costOf({
      model: 'claude-opus-5-5',
      usage: {
        input_tokens: 1_000_000,
        output_tokens: 100_000,
        cache_creation_input_tokens: 10_000,
        cache_read_input_tokens: 100_000,
        iterations: null,
      } as never,
    });

    // 1M × $4 + 10k × $5 + 100k × $0.20 + 100k × $20, per million
    expect(cost.usd).toBeCloseTo(4 + 0.05 + 0.02 + 2, 6);
  });

  it('prices each model of a server-side fallback separately', () => {
    const cost = costOf({
      model: 'claude-opus-4-8',
      usage: {
        input_tokens: 0,
        output_tokens: 0,
        cache_creation_input_tokens: 0,
        cache_read_input_tokens: 0,
        iterations: [
          {
            type: 'message',
            model: 'claude-opus-5-5',
            input_tokens: 1_000_000,
            output_tokens: 0,
            cache_creation_input_tokens: 0,
            cache_read_input_tokens: 0,
            cache_creation: null,
          },
          {
            type: 'fallback_message',
            model: 'claude-opus-4-8',
            input_tokens: 1_000_000,
            output_tokens: 0,
            cache_creation_input_tokens: 0,
            cache_read_input_tokens: 0,
            cache_creation: null,
          },
        ],
      } as never,
    });

    expect(cost.usage.map((entry) => entry.model)).toEqual([
      'claude-opus-5-5',
      'claude-opus-4-8',
    ]);
    expect(cost.usd).toBeCloseTo(4 + 5, 6);
  });

  it('reports an unknown cost for an unpriced model instead of zero', () => {
    const cost = costOf({
      model: 'claude-unknown',
      usage: {
        input_tokens: 10,
        output_tokens: 10,
        cache_creation_input_tokens: null,
        cache_read_input_tokens: null,
        iterations: null,
      } as never,
    });

    expect(cost.usd).toBeNull();
  });
});

describe('evalCatalog', () => {
  it('offers every System Category with a stable id, "Impuestos y percepciones" included', () => {
    const catalog = evalCatalog();

    expect(catalog.map((category) => category.name)).toContain(
      'Impuestos y percepciones',
    );
    expect(new Set(catalog.map((category) => category.id)).size).toBe(
      catalog.length,
    );
    expect(evalCatalog()).toEqual(catalog);
  });
});
