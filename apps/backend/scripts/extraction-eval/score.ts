import { normalizeCardholderName } from '../../src/statement-imports/cardholder-name.js';
import type {
  ExtractedLine,
  ExtractedLineKind,
  StatementExtraction,
} from '../../src/statement-imports/extractor/statement-extraction.schema.js';
import type { CatalogCategory } from '../../src/statement-imports/extractor/statement-extractor.js';

/**
 * Scores one extraction against its hand-written expected extraction. Pure:
 * the eval runner (run.ts) feeds it whatever the extractor returned.
 *
 * Every metric is a {@link Ratio}, so samples add up into an overall score by
 * summing hits and totals (a micro-average: long Statements weigh more).
 */

export interface Ratio {
  hits: number;
  total: number;
}

type Currency = 'ARS' | 'USD';
const CURRENCIES: Currency[] = ['ARS', 'USD'];

export interface TotalsCheck {
  /** This period's charges according to the expected extraction. */
  expected: string;
  /** The same sum over the extracted lines. */
  extracted: string;
  pass: boolean;
}

export interface SampleScore {
  /** Line recall: expected lines found in the extraction. */
  recall: Ratio;
  /** Line precision: extracted lines that match an expected one. */
  precision: Ratio;
  /** The rest are measured over matched line pairs. */
  amount: Ratio;
  currency: Ratio;
  kind: Ratio;
  date: Ratio;
  /** Pairs where either side is an INSTALLMENT: kind, number and count all right. */
  installments: Ratio;
  /** The Card each line resolves to (label + last four), as the import pipeline resolves it. */
  card: Ratio;
  /**
   * Lines that resolve to a Card: the Cardholder each resolves to, equal after
   * normalization or one name's words a subset of the other's (a printed short
   * name against the full one).
   */
  cardholder: Ratio;
  /** Same, also accepting initials ("M LOPEZ" = "LOPEZ, MARIA"). */
  cardholderLenient: Ratio;
  /** isStatement, issuer, account suffix, closing and due dates. */
  header: Ratio;
  /** Declared totals per Currency, over the fields the expected extraction fills in. */
  declaredTotals: Ratio;
  /** Per Currency: the extracted lines add up to the expected period charges. */
  totalsCheck: Ratio;
  totalsByCurrency: Record<Currency, TotalsCheck>;
  /** "Cuotas a vencer" months transcribed right. */
  upcoming: Ratio;
  /** Charge lines whose category is a real catalog entry (informational: ids differ per database). */
  categoryInCatalog: Ratio;
  // Soft metrics: judgement calls, reported apart from the headline ones.
  /** Paired lines whose merchantName matches leniently (it's free-form). */
  merchantName: Ratio;
  /** Expected Cards (found by label) whose network matches. */
  cardNetwork: Ratio;
  /** Lines that resolve to a Card: the Cardholder, exact after normalization (what the pipeline matches). */
  cardholderExact: Ratio;
  /** Lines without a Card (payments, fees): the Cardholder, leniently. */
  cardholderNoCard: Ratio;
  /** "Cuotas a vencer" months that aggregate later months, or that the expected file marks soft. */
  upcomingSoft: Ratio;
  /** Human-readable differences, for the per-sample report. */
  differences: string[];
}

export const METRIC_NAMES = [
  'recall',
  'precision',
  'amount',
  'currency',
  'kind',
  'date',
  'installments',
  'card',
  'cardholder',
  'cardholderLenient',
  'header',
  'declaredTotals',
  'totalsCheck',
  'upcoming',
  'categoryInCatalog',
] as const;

/** Reported separately, never in the headline accuracy. */
export const SOFT_METRIC_NAMES = [
  'merchantName',
  'cardNetwork',
  'cardholderExact',
  'cardholderNoCard',
  'upcomingSoft',
] as const;
export type MetricName =
  | (typeof METRIC_NAMES)[number]
  | (typeof SOFT_METRIC_NAMES)[number];

export interface ScoreOptions {
  /**
   * "Cuotas a vencer" months (YYYY-MM) the expected file marks `"soft": true`:
   * figures a model may fairly miss, e.g. read from the legal text.
   */
  softUpcomingMonths?: string[];
}

const CHARGE_KINDS: ReadonlySet<ExtractedLineKind> = new Set([
  'PURCHASE',
  'INSTALLMENT',
  'TAX',
  'INTEREST',
  'FEE',
]);

function ratio(hits = 0, total = 0): Ratio {
  return { hits, total };
}

function tally(target: Ratio, ok: boolean): boolean {
  target.total += 1;
  if (ok) target.hits += 1;
  return ok;
}

/** Amounts as integer cents, so "1540" and "1540.00" compare equal. */
function cents(amount: string | null | undefined): number | null {
  if (amount === null || amount === undefined) return null;
  return Math.round(Number(amount) * 100);
}

function formatCents(value: number): string {
  return (value / 100).toFixed(2);
}

function stripAccents(text: string): string {
  return text.normalize('NFD').replace(/\p{Diacritic}/gu, '');
}

function words(text: string): string[] {
  return stripAccents(text)
    .toUpperCase()
    .split(/[^A-Z0-9]+/)
    .filter((word) => word.length > 0);
}

/** Merchant words that carry a letter: reference numbers don't identify a line. */
function merchantWords(raw: string): Set<string> {
  return new Set(words(raw).filter((word) => /[A-Z]/.test(word)));
}

/**
 * How alike two merchants read, 0 to 1: 1 when one is a prefix of the other
 * ignoring spaces and punctuation ("TRANSFERENCIA DEUDA 1,00 TC1540" ~
 * "TRANSFERENCIA DEUDA", "Mercado Libre" ~ "MERCADOLIBRE"); otherwise the mean
 * of the Jaccard index and the overlap coefficient of their words, so a line
 * printed over two rows still resembles its one-row reading.
 */
function merchantSimilarity(a: string, b: string): number {
  const [compactA, compactB] = [words(a).join(''), words(b).join('')];
  const [shorter, longer] = [compactA, compactB].sort((x, y) => x.length - y.length);
  if (shorter.length >= 3 && longer.startsWith(shorter)) return 1;

  const [wordsA, wordsB] = [merchantWords(a), merchantWords(b)];
  if (wordsA.size === 0 || wordsB.size === 0) return 0;
  let shared = 0;
  for (const word of wordsA) if (wordsB.has(word)) shared += 1;
  const jaccard = shared / (wordsA.size + wordsB.size - shared);
  const overlap = shared / Math.min(wordsA.size, wordsB.size);
  return (jaccard + overlap) / 2;
}

/** Lenient merchant match, for rawMerchant and merchantName alike. */
export function sameMerchantLenient(a: string, b: string): boolean {
  return merchantSimilarity(a, b) >= 0.5;
}

function describe(line: ExtractedLine): string {
  return `${line.date ?? 's/f'} ${line.rawMerchant} ${line.currency} ${line.amount} ${line.kind}`;
}

// ---------------------------------------------------------------------------
// Line matching

interface Pair {
  expected: ExtractedLine;
  extracted: ExtractedLine;
}

/**
 * Pairs expected and extracted lines greedily by similarity: merchant words
 * first, then same amount and Currency, date and kind as tie-breakers. A pair
 * needs a clearly similar merchant, or the same amount plus some other
 * agreement, so a wrong amount still pairs (and counts against amount
 * accuracy) instead of turning into a miss plus an extra line.
 */
export function matchLines(
  expected: ExtractedLine[],
  extracted: ExtractedLine[],
) {
  const candidates: { i: number; j: number; score: number }[] = [];
  expected.forEach((want, i) => {
    extracted.forEach((got, j) => {
      const similarity = merchantSimilarity(want.rawMerchant, got.rawMerchant);
      const sameAmount =
        cents(want.amount) === cents(got.amount) &&
        want.currency === got.currency;
      const sameDate = want.date === got.date;
      if (similarity < 0.5 && !(sameAmount && (similarity > 0 || sameDate)))
        return;
      const score =
        2 * similarity +
        (sameAmount ? 2 : 0) +
        (sameDate ? 0.5 : 0) +
        (want.kind === got.kind ? 0.25 : 0);
      candidates.push({ i, j, score });
    });
  });
  candidates.sort((a, b) => b.score - a.score || a.i - b.i || a.j - b.j);

  const usedExpected = new Set<number>();
  const usedExtracted = new Set<number>();
  const pairs: Pair[] = [];
  for (const { i, j } of candidates) {
    if (usedExpected.has(i) || usedExtracted.has(j)) continue;
    usedExpected.add(i);
    usedExtracted.add(j);
    pairs.push({ expected: expected[i], extracted: extracted[j] });
  }
  return {
    pairs,
    missing: expected.filter((_line, i) => !usedExpected.has(i)),
    extra: extracted.filter((_line, j) => !usedExtracted.has(j)),
  };
}

// ---------------------------------------------------------------------------
// Card and Cardholder attribution, as the import pipeline resolves it
// (src/statement-imports/pipeline/cards-step.ts): last four first, then the
// card label, narrowed by the section's Cardholder; a line's Cardholder is
// its section's, else its Card's, else the primary Cardholder.

interface Attribution {
  card: string | null;
  cardholder: string | null;
  cardholderRaw: string | null;
}

function normalizeLabel(label: string): string {
  return label.trim().replace(/\s+/g, ' ').toUpperCase();
}

export function attributionOf(
  extraction: StatementExtraction,
): (line: ExtractedLine) => Attribution {
  const cards = extraction.cards.map((card) => ({
    label: normalizeLabel(card.label),
    lastFour: card.lastFour,
    holder: normalizeCardholderName(card.cardholderName),
    holderRaw: card.cardholderName,
  }));
  const titular =
    extraction.cards.find((card) => !card.additional) ?? extraction.cards[0];
  const primaryRaw =
    titular?.cardholderName ??
    extraction.lines.find((line) => line.cardholderName)?.cardholderName ??
    null;

  return (line) => {
    const sectionHolder = line.cardholderName
      ? normalizeCardholderName(line.cardholderName)
      : null;
    let card = line.cardLastFour
      ? cards.find((candidate) => candidate.lastFour === line.cardLastFour)
      : undefined;
    if (!card) {
      let candidates = line.cardLabel
        ? cards.filter(
            (candidate) => candidate.label === normalizeLabel(line.cardLabel!),
          )
        : cards;
      if (sectionHolder) {
        const ofHolder = candidates.filter(
          (candidate) => candidate.holder === sectionHolder,
        );
        if (ofHolder.length > 0) candidates = ofHolder;
      }
      card = candidates.length === 1 ? candidates[0] : undefined;
    }
    const cardholderRaw = line.cardholderName ?? card?.holderRaw ?? primaryRaw;
    return {
      card: card
        ? `${card.label}${card.lastFour ? ` ${card.lastFour}` : ''}`
        : null,
      cardholder: cardholderRaw ? normalizeCardholderName(cardholderRaw) : null,
      cardholderRaw,
    };
  };
}

/** One name's words are a subset of the other's ("F DORCH" ⊂ "F DORCH"; "WALTER D HEREDIA" ⊃ "WALTER HEREDIA"). */
export function sameCardholderSubset(a: string | null, b: string | null): boolean {
  if (a === null || b === null) return a === b;
  const [shorter, longer] = [words(a), words(b)].sort((x, y) => x.length - y.length);
  if (shorter.length === 0) return false;
  const pool = new Set(longer);
  return shorter.every((word) => pool.has(word));
}

/**
 * Lenient name match: every word of the shorter name matches a word of the
 * longer one, equal or as its initial ("M LOPEZ" ~ "LOPEZ, MARIA JOSEFINA").
 */
export function sameCardholderLenient(
  a: string | null,
  b: string | null,
): boolean {
  if (a === null || b === null) return a === b;
  const [shorter, longer] = [words(a), words(b)].sort(
    (x, y) => x.length - y.length,
  );
  if (shorter.length === 0) return false;
  const pool = [...longer];
  return shorter.every((word) => {
    const index = pool.findIndex(
      (candidate) =>
        candidate === word ||
        (word.length === 1 && candidate.startsWith(word)) ||
        (candidate.length === 1 && word.startsWith(candidate)),
    );
    if (index === -1) return false;
    pool.splice(index, 1);
    return true;
  });
}

// ---------------------------------------------------------------------------

function normalizeIssuer(issuer: string): string {
  return words(issuer).join(' ');
}

/** This period's charges per Currency: purchases, installments, taxes, interest and fees, minus refunds. */
export function periodCharges(
  lines: ExtractedLine[],
): Record<Currency, number> {
  const sums: Record<Currency, number> = { ARS: 0, USD: 0 };
  for (const line of lines) {
    const amount = cents(line.amount) ?? 0;
    if (CHARGE_KINDS.has(line.kind)) sums[line.currency] += amount;
    else if (line.kind === 'REFUND') sums[line.currency] -= amount;
  }
  return sums;
}

function sameAmountOrZero(a: string | null, b: string | null): boolean {
  return (cents(a) ?? 0) === (cents(b) ?? 0);
}

export function scoreExtraction(
  expected: StatementExtraction,
  extracted: StatementExtraction,
  catalog: CatalogCategory[],
  options: ScoreOptions = {},
): SampleScore {
  const score: SampleScore = {
    recall: ratio(),
    precision: ratio(),
    amount: ratio(),
    currency: ratio(),
    kind: ratio(),
    date: ratio(),
    installments: ratio(),
    card: ratio(),
    cardholder: ratio(),
    cardholderLenient: ratio(),
    header: ratio(),
    declaredTotals: ratio(),
    totalsCheck: ratio(),
    totalsByCurrency: {} as Record<Currency, TotalsCheck>,
    upcoming: ratio(),
    categoryInCatalog: ratio(),
    merchantName: ratio(),
    cardNetwork: ratio(),
    cardholderExact: ratio(),
    cardholderNoCard: ratio(),
    upcomingSoft: ratio(),
    differences: [],
  };
  const differ = (text: string) => score.differences.push(text);

  // Lines
  const { pairs, missing, extra } = matchLines(expected.lines, extracted.lines);
  score.recall = ratio(pairs.length, expected.lines.length);
  score.precision = ratio(pairs.length, extracted.lines.length);
  for (const line of missing) differ(`missing line: ${describe(line)}`);
  for (const line of extra) differ(`extra line: ${describe(line)}`);

  const expectedAttribution = attributionOf(expected);
  const extractedAttribution = attributionOf(extracted);
  for (const { expected: want, extracted: got } of pairs) {
    const label = `${want.rawMerchant} (${want.currency} ${want.amount})`;
    if (!tally(score.amount, cents(want.amount) === cents(got.amount))) {
      differ(`amount: ${label} → ${got.amount}`);
    }
    if (!tally(score.currency, want.currency === got.currency))
      differ(`currency: ${label} → ${got.currency}`);
    if (!tally(score.kind, want.kind === got.kind))
      differ(`kind: ${label} ${want.kind} → ${got.kind}`);
    if (!tally(score.date, want.date === got.date))
      differ(`date: ${label} ${want.date} → ${got.date}`);
    if (want.kind === 'INSTALLMENT' || got.kind === 'INSTALLMENT') {
      const ok =
        want.kind === got.kind &&
        want.installmentNumber === got.installmentNumber &&
        want.installmentCount === got.installmentCount;
      if (!tally(score.installments, ok)) {
        differ(
          `installment: ${label} ${want.kind} ${want.installmentNumber}/${want.installmentCount} → ` +
            `${got.kind} ${got.installmentNumber}/${got.installmentCount}`,
        );
      }
    }
    if (!tally(score.merchantName, sameMerchantLenient(want.merchantName, got.merchantName)))
      differ(`soft merchantName: ${label} ${want.merchantName} → ${got.merchantName}`);
    const wantWho = expectedAttribution(want);
    const gotWho = extractedAttribution(got);
    if (!tally(score.card, wantWho.card === gotWho.card))
      differ(`card: ${label} ${wantWho.card} → ${gotWho.card}`);
    const cardholderChange = `${label} ${wantWho.cardholderRaw} → ${gotWho.cardholderRaw}`;
    const lenient = sameCardholderLenient(wantWho.cardholderRaw, gotWho.cardholderRaw);
    if (wantWho.card === null) {
      if (!tally(score.cardholderNoCard, lenient)) differ(`soft cardholder (no card): ${cardholderChange}`);
      continue;
    }
    const exact = wantWho.cardholder === gotWho.cardholder;
    tally(score.cardholderExact, exact);
    if (!tally(score.cardholder, exact || sameCardholderSubset(wantWho.cardholderRaw, gotWho.cardholderRaw)))
      differ(`cardholder: ${cardholderChange}`);
    else if (!exact) differ(`soft cardholder (exact): ${cardholderChange}`);
    tally(score.cardholderLenient, lenient);
  }

  // Card networks (soft: banks' own cards have no international network)
  for (const card of expected.cards) {
    const found = extracted.cards.find(
      (candidate) => normalizeLabel(candidate.label) === normalizeLabel(card.label),
    );
    const network = (value: string | null | undefined) => (value ? normalizeIssuer(value) : null);
    if (!tally(score.cardNetwork, found !== undefined && network(card.network) === network(found.network)))
      differ(`soft network: ${card.label} ${card.network} → ${found ? found.network : '—'}`);
  }

  // Header
  if (!tally(score.header, expected.isStatement === extracted.isStatement)) {
    differ(`isStatement: ${expected.isStatement} → ${extracted.isStatement}`);
  }
  const want = expected.statement;
  const got = extracted.statement;
  if (want) {
    const fields: [string, string | null, string | null | undefined][] = [
      [
        'issuer',
        normalizeIssuer(want.issuer),
        got && normalizeIssuer(got.issuer),
      ],
      ['accountSuffix', want.accountSuffix, got?.accountSuffix],
      ['closingDate', want.closingDate, got?.closingDate],
      ['dueDate', want.dueDate, got?.dueDate],
    ];
    for (const [name, value, actual] of fields) {
      if (!tally(score.header, got !== null && value === actual))
        differ(`${name}: ${value} → ${actual ?? '—'}`);
    }

    // Declared totals: null in the expected extraction means "not scored".
    for (const currency of CURRENCIES) {
      const wantTotals = want.totals[currency];
      if (!wantTotals) continue;
      const gotTotals = got?.totals[currency] ?? null;
      for (const field of [
        'balanceDue',
        'previousBalance',
        'payments',
        'periodCharges',
      ] as const) {
        if (wantTotals[field] === null) continue;
        const actual = gotTotals?.[field] ?? null;
        if (
          !tally(
            score.declaredTotals,
            actual !== null && cents(actual) === cents(wantTotals[field]),
          )
        ) {
          differ(
            `totals ${currency} ${field}: ${wantTotals[field]} → ${actual ?? '—'}`,
          );
        }
      }
    }
  }

  // Totals check: do the extracted lines add up to the period's charges?
  const wantCharges = periodCharges(expected.lines);
  const gotCharges = periodCharges(extracted.lines);
  for (const currency of CURRENCIES) {
    const check: TotalsCheck = {
      expected: formatCents(wantCharges[currency]),
      extracted: formatCents(gotCharges[currency]),
      pass: wantCharges[currency] === gotCharges[currency],
    };
    score.totalsByCurrency[currency] = check;
    if (wantCharges[currency] === 0 && gotCharges[currency] === 0) continue;
    if (!tally(score.totalsCheck, check.pass)) {
      differ(
        `totals check ${currency}: lines add up to ${check.extracted}, expected ${check.expected}`,
      );
    }
  }

  // "Cuotas a vencer"
  const wantMonths = expected.upcomingInstallmentTotals;
  const gotMonths = extracted.upcomingInstallmentTotals ?? [];
  if (wantMonths === null) {
    if (
      !tally(
        score.upcoming,
        extracted.upcomingInstallmentTotals === null || gotMonths.length === 0,
      )
    ) {
      differ(
        `upcoming installments: none expected, got ${gotMonths.length} months`,
      );
    }
  } else {
    const softMonths = new Set(options.softUpcomingMonths ?? []);
    const isSoft = (month: { month: string; includesLaterMonths: boolean }) =>
      month.includesLaterMonths || softMonths.has(month.month);
    for (const month of wantMonths) {
      const found = gotMonths.find(
        (candidate) => candidate.month === month.month,
      );
      const ok =
        found !== undefined &&
        sameAmountOrZero(month.ARS, found.ARS) &&
        sameAmountOrZero(month.USD, found.USD) &&
        month.includesLaterMonths === found.includesLaterMonths;
      if (!tally(isSoft(month) ? score.upcomingSoft : score.upcoming, ok)) {
        differ(
          `${isSoft(month) ? 'soft ' : ''}upcoming ${month.month}: ARS ${month.ARS} USD ${month.USD}${month.includesLaterMonths ? ' (+later)' : ''} → ` +
            (found
              ? `ARS ${found.ARS} USD ${found.USD}${found.includesLaterMonths ? ' (+later)' : ''}`
              : '—'),
        );
      }
    }
    for (const month of gotMonths) {
      if (!wantMonths.some((candidate) => candidate.month === month.month)) {
        tally(isSoft(month) ? score.upcomingSoft : score.upcoming, false);
        differ(`${isSoft(month) ? 'soft ' : ''}upcoming ${month.month}: not expected`);
      }
    }
  }

  // Categories (informational)
  for (const line of extracted.lines) {
    if (!CHARGE_KINDS.has(line.kind)) continue;
    const category = line.category;
    tally(
      score.categoryInCatalog,
      category !== null &&
        catalog.some(
          (entry) =>
            entry.id === category.id && entry.source === category.source,
        ),
    );
  }

  return score;
}

/** Sums sample scores into an overall one (differences dropped). */
export function addScores(scores: SampleScore[]): Record<MetricName, Ratio> {
  const names = [...METRIC_NAMES, ...SOFT_METRIC_NAMES];
  const total = Object.fromEntries(
    names.map((name) => [name, ratio()]),
  ) as Record<MetricName, Ratio>;
  for (const score of scores) {
    for (const name of names) {
      total[name].hits += score[name].hits;
      total[name].total += score[name].total;
    }
  }
  return total;
}

export function formatRatio({ hits, total }: Ratio): string {
  if (total === 0) return '—';
  return `${((100 * hits) / total).toFixed(1)}% (${hits}/${total})`;
}
