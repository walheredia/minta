import { readdir, readFile, stat } from 'node:fs/promises';
import { extname, join, parse } from 'node:path';
import { SYSTEM_CATEGORY_CATALOG } from '../../src/expense-categories/system-categories.catalog.js';
import {
  statementExtractionSchema,
  type StatementExtraction,
} from '../../src/statement-imports/extractor/statement-extraction.schema.js';
import { openPdf } from '../../src/statement-imports/pdf-decryption.js';
import type {
  CatalogCategory,
  ImageMediaType,
  StatementSource,
} from '../../src/statement-imports/extractor/statement-extractor.js';

/**
 * The samples directory (outside the repository: real Statements carry
 * personal data):
 *
 *   <dir>/<name>.pdf               one PDF Statement
 *   <dir>/<name>/*.png|jpg|webp    one Statement as screenshots, in file-name order
 *   <dir>/expected/<name>.json     its expected extraction (the extractor's schema)
 *
 * `expected/` and `eval-runs/` (the runner's output) are not samples.
 */
export interface Sample {
  name: string;
  source: StatementSource;
  expected: StatementExtraction;
  /** "Cuotas a vencer" months the expected file marks `"soft": true` (see score.ts). */
  softUpcomingMonths: string[];
}

/** Months of `upcomingInstallmentTotals` entries carrying the eval-only `"soft": true` marker. */
function softUpcomingMonthsOf(raw: unknown): string[] {
  const months = (raw as { upcomingInstallmentTotals?: unknown } | null)?.upcomingInstallmentTotals;
  if (!Array.isArray(months)) return [];
  return months
    .filter((month: unknown): month is { month: string; soft: true } => {
      const entry = month as { month?: unknown; soft?: unknown } | null;
      return entry?.soft === true && typeof entry.month === 'string';
    })
    .map((month) => month.month);
}

const IMAGE_TYPES: Record<string, ImageMediaType> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
};

const RESERVED_DIRECTORIES = new Set(['expected', 'eval-runs']);

export interface LoadedSamples {
  samples: Sample[];
  /** Samples skipped because their expected extraction is missing. */
  withoutExpected: string[];
}

async function sourceOf(path: string): Promise<StatementSource | null> {
  const info = await stat(path);
  if (info.isFile()) {
    if (extname(path).toLowerCase() !== '.pdf') return null;
    // Decrypted the way the pipeline does before extraction (ticket 08). The
    // eval can't ask for a password, so only PDFs the empty one opens run.
    const opened = await openPdf(await readFile(path));
    if (opened.status !== 'OPEN') {
      throw new Error(`${parse(path).base} needs a password; save an unencrypted copy to evaluate it.`);
    }
    return { kind: 'PDF', data: opened.data };
  }
  const files = (await readdir(path))
    .filter((file) => IMAGE_TYPES[extname(file).toLowerCase()])
    .sort();
  if (files.length === 0) return null;
  return {
    kind: 'IMAGES',
    images: await Promise.all(
      files.map(async (file) => ({
        data: await readFile(join(path, file)),
        mediaType: IMAGE_TYPES[extname(file).toLowerCase()],
      })),
    ),
  };
}

export async function loadSamples(directory: string): Promise<LoadedSamples> {
  const entries = (await readdir(directory))
    .filter((entry) => !entry.startsWith('.'))
    .sort();
  const samples: Sample[] = [];
  const withoutExpected: string[] = [];

  for (const entry of entries) {
    if (RESERVED_DIRECTORIES.has(entry)) continue;
    const source = await sourceOf(join(directory, entry));
    if (!source) continue;

    const name = source.kind === 'PDF' ? parse(entry).name : entry;
    let raw: string;
    try {
      raw = await readFile(join(directory, 'expected', `${name}.json`), 'utf8');
    } catch {
      withoutExpected.push(name);
      continue;
    }
    const json: unknown = JSON.parse(raw);
    const parsed = statementExtractionSchema.safeParse(json);
    if (!parsed.success) {
      throw new Error(
        `expected/${name}.json does not match the extraction schema:\n${parsed.error.message}`,
      );
    }
    samples.push({ name, source, expected: parsed.data, softUpcomingMonths: softUpcomingMonthsOf(json) });
  }
  return { samples, withoutExpected };
}

/**
 * The System Category catalog the extractor picks from, in the pipeline's
 * order (group, then name). Ids are stable placeholders, since production ids
 * come from the database; that keeps the cached prompt prefix identical
 * across eval runs.
 */
export function evalCatalog(): CatalogCategory[] {
  const entries = Object.entries(SYSTEM_CATEGORY_CATALOG).flatMap(
    ([group, names]) => names.map((name) => ({ group, name })),
  );
  entries.sort(
    (a, b) =>
      a.group.localeCompare(b.group, 'es') ||
      a.name.localeCompare(b.name, 'es'),
  );
  return entries.map(({ group, name }, index) => ({
    id: `system-${String(index + 1).padStart(3, '0')}`,
    name,
    source: 'SYSTEM' as const,
    group,
  }));
}
