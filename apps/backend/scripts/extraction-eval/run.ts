/**
 * Extraction eval: runs the Statement Extractor over real sample Statements
 * and scores each result against its hand-written expected extraction.
 * Manual, never in CI. See README.md in this directory for how and when.
 *
 *   pnpm eval:extraction <samples-dir> --fake        # no network: oracle extractor, scores ~100%
 *   pnpm eval:extraction <samples-dir> --fake=empty  # no network: empty extractor, scores ~0%
 *   pnpm eval:extraction <samples-dir>               # prints the plan for a real run, sends nothing
 *   pnpm eval:extraction <samples-dir> --yes         # REAL run: sends the Statements to Claude, costs money
 */
import 'dotenv/config';
import type { BetaMessage } from '@anthropic-ai/sdk/resources/beta/messages/messages';
import { appendFile, mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { ClaudeStatementExtractor } from '../../src/statement-imports/extractor/claude-statement-extractor.js';
import type { StatementExtraction } from '../../src/statement-imports/extractor/statement-extraction.schema.js';
import type { StatementExtractor } from '../../src/statement-imports/extractor/statement-extractor.js';
import { costOf, type MessageCost } from './cost.js';
import { evalCatalog, loadSamples, type Sample } from './samples.js';
import {
  addScores,
  formatRatio,
  METRIC_NAMES,
  scoreExtraction,
  SOFT_METRIC_NAMES,
  type MetricName,
  type SampleScore,
} from './score.js';

const MODEL = 'claude-opus-5-5';

const USAGE = `Usage: pnpm eval:extraction <samples-dir> [--fake[=oracle|empty]] [--yes] [--reps N]
                                      [--concurrency N] [--timeout-s N] [--out DIR]`;

type Mode = 'claude' | 'oracle' | 'empty';

const EMPTY_EXTRACTION: StatementExtraction = {
  isStatement: false,
  mixedScreenshots: false,
  statement: null,
  cards: [],
  lines: [],
  upcomingInstallmentTotals: null,
};

/** Fake extractors, to check the runner and the grader end to end without the API. */
function fakeExtractor(
  mode: 'oracle' | 'empty',
  sample: Sample,
): StatementExtractor {
  return {
    extract: () =>
      Promise.resolve(
        structuredClone(mode === 'oracle' ? sample.expected : EMPTY_EXTRACTION),
      ),
  };
}

interface CaseResult {
  sample: string;
  rep: number;
  status: 'ok' | 'error';
  failure?: string;
  score?: SampleScore;
  extraction?: StatementExtraction;
  cost: MessageCost | null;
  stopReason: string | null;
  servedModel: string | null;
  seconds: number;
}

function withTimeout<T>(promise: Promise<T>, seconds: number): Promise<T> {
  let timer: NodeJS.Timeout;
  return Promise.race([
    promise.finally(() => clearTimeout(timer)),
    new Promise<T>((_resolve, reject) => {
      timer = setTimeout(
        () => reject(new Error(`timed out after ${seconds}s`)),
        seconds * 1000,
      );
    }),
  ]);
}

function failureOf(error: unknown): string {
  const parts: string[] = [];
  let current: unknown = error;
  while (current instanceof Error) {
    parts.push(current.message);
    current = current.cause;
  }
  return parts.join(' ← ') || String(error);
}

async function runCase(
  mode: Mode,
  sample: Sample,
  rep: number,
  timeoutS: number,
): Promise<CaseResult> {
  const catalog = evalCatalog();
  let message: BetaMessage | null = null;
  const extractor =
    mode === 'claude'
      ? new ClaudeStatementExtractor({
          onMessage: (final) => (message = final),
        })
      : fakeExtractor(mode, sample);

  const started = performance.now();
  const base = { sample: sample.name, rep };
  const meta = () => {
    const final = message as BetaMessage | null;
    return {
      cost: final ? costOf(final) : null,
      stopReason: final?.stop_reason ?? null,
      servedModel: final?.model ?? null,
      seconds: (performance.now() - started) / 1000,
    };
  };
  try {
    const extraction = await withTimeout(
      extractor.extract({ source: sample.source, catalog }),
      timeoutS,
    );
    const score = scoreExtraction(sample.expected, extraction, catalog, {
      softUpcomingMonths: sample.softUpcomingMonths,
    });
    return { ...base, status: 'ok', score, extraction, ...meta() };
  } catch (error) {
    return { ...base, status: 'error', failure: failureOf(error), ...meta() };
  }
}

async function pool<T, R>(
  items: T[],
  limit: number,
  work: (item: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = [];
  let next = 0;
  const workers = Array.from(
    { length: Math.min(limit, items.length) },
    async () => {
      while (next < items.length) {
        const index = next++;
        results[index] = await work(items[index]);
      }
    },
  );
  await Promise.all(workers);
  return results;
}

const SHORT_NAMES: Record<MetricName, string> = {
  recall: 'recall',
  precision: 'precision',
  amount: 'amount',
  currency: 'currency',
  kind: 'kind',
  date: 'date',
  installments: 'installments',
  card: 'card',
  cardholder: 'cardholder',
  cardholderLenient: 'cardholder~',
  header: 'header',
  declaredTotals: 'declared totals',
  totalsCheck: 'totals check',
  upcoming: 'cuotas a vencer',
  categoryInCatalog: 'category valid',
  merchantName: 'merchant name~',
  cardNetwork: 'card network',
  cardholderExact: 'cardholder exact',
  cardholderNoCard: 'cardholder, no card',
  upcomingSoft: 'cuotas a vencer, aggregated',
};

function report(results: CaseResult[], mode: Mode): string {
  const out: string[] = [];
  const ok = results.filter((result) => result.status === 'ok' && result.score);
  const label = (result: CaseResult) =>
    results.some((r) => r.rep > 0)
      ? `${result.sample} #${result.rep}`
      : result.sample;

  out.push(
    `Extraction eval — extractor: ${mode === 'claude' ? MODEL : `fake (${mode})`}`,
  );
  out.push(
    `${results.length} runs, ${ok.length} scored, ${results.length - ok.length} failed`,
    '',
  );

  const metricRow = (name: MetricName): [string, ...string[]] => [
    SHORT_NAMES[name],
    ...ok.map((result) => formatRatio(result.score![name])),
    formatRatio(addScores(ok.map((result) => result.score!))[name]),
  ];
  const rows: [string, ...string[]][] = [
    ['metric', ...ok.map(label), 'overall'],
    ...METRIC_NAMES.map(metricRow),
    ['soft (not in the headline)', ...ok.map(() => ''), ''],
    ...SOFT_METRIC_NAMES.map(metricRow),
  ];
  const widths = rows[0].map((_cell, column) =>
    Math.max(...rows.map((row) => row[column].length)),
  );
  for (const row of rows)
    out.push(row.map((cell, column) => cell.padEnd(widths[column])).join('  '));
  out.push('');

  for (const result of ok) {
    const totals = result.score!.totalsByCurrency;
    out.push(
      `${label(result)}: totals ARS ${totals.ARS.extracted} vs ${totals.ARS.expected}, USD ${totals.USD.extracted} vs ${totals.USD.expected}` +
        ` · ${result.seconds.toFixed(1)}s · ${formatUsd(result.cost)}${result.servedModel && result.servedModel !== MODEL && mode === 'claude' ? ` · SERVED BY ${result.servedModel}` : ''}`,
    );
  }
  for (const result of results.filter((r) => r.status === 'error')) {
    out.push(
      `${label(result)}: FAILED (${result.failure}) · stop ${result.stopReason ?? '—'} · ${formatUsd(result.cost)}`,
    );
  }

  const known = results.map((result) => result.cost?.usd);
  const spent = known.reduce<number>((sum, usd) => sum + (usd ?? 0), 0);
  const unpriced = results.filter(
    (result) => result.cost && result.cost.usd === null,
  ).length;
  const tokens = results.flatMap((result) => result.cost?.usage ?? []);
  const sum = (
    key:
      'inputTokens' | 'outputTokens' | 'cacheWriteTokens' | 'cacheReadTokens',
  ) => tokens.reduce((total, entry) => total + entry[key], 0);
  out.push(
    '',
    `API cost of this run: $${spent.toFixed(4)}${unpriced ? ` (+ ${unpriced} responses from unpriced models)` : ''}` +
      ` — tokens in ${sum('inputTokens')}, out ${sum('outputTokens')}, cache write ${sum('cacheWriteTokens')}, cache read ${sum('cacheReadTokens')}`,
  );

  for (const result of ok) {
    const { differences } = result.score!;
    out.push('', `--- ${label(result)}: ${differences.length} differences`);
    for (const difference of differences) out.push(`  ${difference}`);
  }
  return out.join('\n');
}

function formatUsd(cost: MessageCost | null): string {
  if (!cost) return 'no API call';
  return cost.usd === null
    ? 'cost unknown (unpriced model)'
    : `$${cost.usd.toFixed(4)}`;
}

async function main(): Promise<number> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      fake: { type: 'string' },
      yes: { type: 'boolean', default: false },
      reps: { type: 'string', default: '1' },
      concurrency: { type: 'string', default: '3' },
      'timeout-s': { type: 'string', default: '900' },
      out: { type: 'string' },
      help: { type: 'boolean', default: false },
    },
    // `--fake` alone means the oracle.
    args: process.argv
      .slice(2)
      .map((arg) => (arg === '--fake' ? '--fake=oracle' : arg)),
  });
  if (values.help || positionals.length !== 1) {
    console.error(USAGE);
    return values.help ? 0 : 1;
  }
  const mode: Mode =
    values.fake === undefined
      ? 'claude'
      : values.fake === 'empty'
        ? 'empty'
        : 'oracle';
  if (values.fake !== undefined && !['oracle', 'empty'].includes(values.fake)) {
    console.error(
      `Unknown --fake mode "${values.fake}". Use --fake, --fake=oracle or --fake=empty.`,
    );
    return 1;
  }
  const reps = Math.max(1, Number(values.reps));
  const directory = resolve(positionals[0]);

  const { samples, withoutExpected } = await loadSamples(directory);
  for (const name of withoutExpected)
    console.warn(`Skipping ${name}: no expected/${name}.json`);
  if (samples.length === 0) {
    console.error(`No samples with an expected extraction in ${directory}.`);
    return 1;
  }

  if (mode === 'claude' && !values.yes) {
    console.log(
      [
        `Would run ${samples.length} samples × ${reps} rep(s) = ${samples.length * reps} extractions on ${MODEL}:`,
        ...samples.map(
          (sample) => `  - ${sample.name} (${sample.source.kind})`,
        ),
        '',
        'This sends the Statements (personal data) to the Anthropic API and spends real money.',
        'Nothing was sent. Re-run with --yes once the User has approved the run.',
      ].join('\n'),
    );
    return 2;
  }

  const outDir = resolve(
    values.out ??
      join(
        directory,
        'eval-runs',
        new Date().toISOString().replace(/[:.]/g, '-'),
      ),
  );
  await mkdir(join(outDir, 'extractions'), { recursive: true });

  const cases = samples.flatMap((sample) =>
    Array.from({ length: reps }, (_unused, rep) => ({ sample, rep })),
  );
  const results = await pool(
    cases,
    Math.max(1, Number(values.concurrency)),
    async ({ sample, rep }) => {
      const result = await runCase(
        mode,
        sample,
        rep,
        Number(values['timeout-s']),
      );
      const { extraction, ...row } = result;
      if (extraction) {
        await writeFile(
          join(outDir, 'extractions', `${sample.name}_rep${rep}.json`),
          JSON.stringify(extraction, null, 2),
        );
      }
      // Written as each case finishes, so a crash keeps the finished ones.
      await appendFile(
        join(outDir, row.status === 'ok' ? 'results.jsonl' : 'errors.jsonl'),
        `${JSON.stringify(row)}\n`,
      );
      console.error(
        `${row.status === 'ok' ? 'done' : 'FAILED'}: ${sample.name} #${rep} (${row.seconds.toFixed(1)}s)`,
      );
      return row;
    },
  );

  const summary = report(results, mode);
  await writeFile(join(outDir, 'summary.txt'), `${summary}\n`);
  console.log(summary);
  console.log(`\nResults in ${outDir}`);
  return results.every((result) => result.status === 'ok') ? 0 : 1;
}

main().then(
  (code) => process.exit(code),
  (error: unknown) => {
    console.error(error);
    process.exit(1);
  },
);
