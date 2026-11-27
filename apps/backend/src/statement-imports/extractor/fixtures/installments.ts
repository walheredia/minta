import type { FixtureLine, StatementFixture } from './index.js';

/**
 * Two consecutive Statements of one Card Account, to follow installment
 * plans from one month to the next (ADR 0007). Notations as printed by real
 * issuers: `C.01/06`, `Cuota 03/04`, and a plan first seen mid-way.
 */

function installment(
  overrides: Partial<FixtureLine> &
    Pick<FixtureLine, 'rawMerchant' | 'merchantName' | 'amount' | 'date' | 'installmentNumber' | 'installmentCount'>,
): FixtureLine {
  return {
    cardLabel: null,
    cardLastFour: null,
    cardholderName: null,
    currency: 'ARS',
    kind: 'INSTALLMENT',
    category: 'Otros',
    confident: true,
    ...overrides,
  };
}

const statementOf = (closingDate: string, dueDate: string) => ({
  issuer: 'BBVA',
  accountSuffix: '5150',
  closingDate,
  dueDate,
  totals: {
    ARS: { balanceDue: null, previousBalance: null, payments: null, periodCharges: null },
    USD: { balanceDue: null, previousBalance: null, payments: null, periodCharges: null },
  },
});

const cards = [
  { label: 'Visa Gold', network: 'Visa', lastFour: null, cardholderName: 'LUCIA DIAZ', additional: false },
];

const sport = { rawMerchant: 'SPORT 78', merchantName: 'Sport 78', amount: '10000.00', date: '2026-10-13', installmentCount: 6 };
const zapateria = {
  rawMerchant: 'ZAPATERIA LUIS',
  merchantName: 'Zapatería Luis',
  amount: '5000.00',
  date: '2026-08-20',
  installmentCount: 4,
};
const skillshare = {
  rawMerchant: 'SKILLSHARE',
  merchantName: 'Skillshare',
  amount: '12.00',
  currency: 'USD' as const,
  date: '2026-10-05',
  installmentCount: 3,
};
const heladeria = {
  rawMerchant: 'HELADERIA CADORE',
  merchantName: 'Heladería Cadore',
  amount: '4000.00',
  date: '2026-09-01',
  installmentCount: 3,
};

export const INSTALLMENT_FIXTURES: Record<string, StatementFixture> = {
  /**
   * October: a new 6-installment plan (1/6), a plan first seen mid-way
   * (3/4), a USD plan (1/3) and a plan at 2/3 that the next Statement
   * will leave out.
   */
  'bbva-installments-2026-10': {
    isStatement: true,
    mixedScreenshots: false,
    statement: statementOf('2026-10-29', '2026-11-11'),
    cards,
    lines: [
      installment({ ...sport, rawMerchant: 'SPORT 78 C.01/06', installmentNumber: 1 }),
      installment({ ...zapateria, rawMerchant: 'ZAPATERIA LUIS Cuota 03/04', installmentNumber: 3 }),
      installment({ ...skillshare, rawMerchant: 'SKILLSHARE C.01/03', installmentNumber: 1 }),
      installment({ ...heladeria, rawMerchant: 'HELADERIA CADORE C.02/03', installmentNumber: 2 }),
    ],
    upcomingInstallmentTotals: [
      { month: '2026-11', ARS: '19000.00', USD: '12.00', includesLaterMonths: false },
      { month: '2026-12', ARS: '10000.00', USD: '12.00', includesLaterMonths: false },
      { month: '2027-01', ARS: '10000.00', USD: null, includesLaterMonths: true },
    ],
  },

  /**
   * November: the October plans move on one installment, except the 2/3
   * one, which doesn't show up; and a 12-installment plan first seen at 5.
   */
  'bbva-installments-2026-11': {
    isStatement: true,
    mixedScreenshots: false,
    statement: statementOf('2026-11-28', '2026-12-10'),
    cards,
    lines: [
      installment({ ...sport, rawMerchant: 'SPORT 78 C.02/06', installmentNumber: 2 }),
      installment({ ...zapateria, rawMerchant: 'ZAPATERIA LUIS Cuota 04/04', installmentNumber: 4 }),
      installment({ ...skillshare, rawMerchant: 'SKILLSHARE C.02/03', installmentNumber: 2 }),
      installment({
        rawMerchant: 'MERPAGO*MERCADOLIBRE C.05/12',
        merchantName: 'Mercado Libre',
        amount: '8000.00',
        date: '2026-07-02',
        installmentNumber: 5,
        installmentCount: 12,
      }),
    ],
    upcomingInstallmentTotals: null,
  },
};
