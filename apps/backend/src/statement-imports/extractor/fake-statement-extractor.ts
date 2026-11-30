import { normalizeCategoryKey } from '../../expense-categories/category-name.js';
import type { StatementExtraction } from './statement-extraction.schema.js';
import {
  StatementExtractionError,
  type CatalogCategory,
  type ExtractionInput,
  type StatementExtractor,
} from './statement-extractor.js';
import { fixtureNameOf } from './fixtures/fixture-pdf.js';
import { STATEMENT_FIXTURES, type StatementFixture } from './fixtures/index.js';

/**
 * Statement Extractor for e2e tests and local UI work: no network. The
 * uploaded file names its fixture (see `fixturePdf`), and the fake returns
 * that fixture's hand-written extraction, resolving category names against
 * the catalog it was given, like Claude picks from it.
 *
 * Enabled outside tests with `STATEMENT_EXTRACTOR=fake`;
 * `FAKE_EXTRACTOR_DELAY_MS` slows it down to see the "processing" state.
 */
export class FakeStatementExtractor implements StatementExtractor {
  /** Every input it received, so tests can assert what reached the extractor. */
  readonly calls: ExtractionInput[] = [];

  constructor(
    private readonly fixtures: Record<string, StatementFixture> = STATEMENT_FIXTURES,
    private readonly delayMs = 0,
  ) {}

  async extract(input: ExtractionInput): Promise<StatementExtraction> {
    this.calls.push(input);
    if (this.delayMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, this.delayMs));
    }

    const bytes = input.source.kind === 'PDF' ? input.source.data : input.source.images[0]?.data;
    const name = bytes ? fixtureNameOf(bytes) : null;
    const fixture = name ? this.fixtures[name] : undefined;
    if (!fixture) {
      throw new StatementExtractionError(`No Statement fixture for this file (${name ?? 'unnamed'}).`);
    }
    if ('throws' in fixture) {
      throw new StatementExtractionError(fixture.throws);
    }

    return {
      ...fixture,
      lines: fixture.lines.map(({ category, ...line }) => ({
        ...line,
        category: category === null ? null : categoryNamed(input.catalog, category),
      })),
    };
  }
}

function categoryNamed(catalog: CatalogCategory[], name: string) {
  const key = normalizeCategoryKey(name);
  const category = catalog.find((candidate) => normalizeCategoryKey(candidate.name) === key);
  if (!category) {
    throw new Error(`Statement fixture uses a category missing from the catalog: "${name}".`);
  }
  return { source: category.source, id: category.id };
}
