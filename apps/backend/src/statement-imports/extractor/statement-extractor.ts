import type { StatementExtraction } from './statement-extraction.schema.js';

/**
 * The Statement Extractor: the only seam of Statement Import (ADR 0008).
 * Production reads Statements with Claude (`ClaudeStatementExtractor`); tests
 * and local UI work use `FakeStatementExtractor`, which returns hand-written
 * extractions keyed by fixture.
 */
export interface StatementExtractor {
  extract(input: ExtractionInput): Promise<StatementExtraction>;
}

/** Nest injection token for the active {@link StatementExtractor}. */
export const STATEMENT_EXTRACTOR = Symbol('STATEMENT_EXTRACTOR');

export type ImageMediaType = 'image/jpeg' | 'image/png' | 'image/webp' | 'image/gif';

export type StatementSource =
  /** A (decrypted) PDF Statement. */
  | { kind: 'PDF'; data: Buffer }
  /** Screenshots of one Statement, in upload order. */
  | { kind: 'IMAGES'; images: { data: Buffer; mediaType: ImageMediaType }[] };

/** One Expense Category Claude may choose from. Claude never invents categories. */
export interface CatalogCategory {
  id: string;
  name: string;
  source: 'SYSTEM' | 'HOUSEHOLD';
  /** Spending area of a System Category; null for Household Categories. */
  group: string | null;
}

export interface ExtractionInput {
  source: StatementSource;
  /** System Categories, then the Household's own. */
  catalog: CatalogCategory[];
}

/**
 * The extractor could not produce an extraction (API error, refusal,
 * truncated or invalid output). The failure is on Minta's or the API's side,
 * so it doesn't count against the Household's quota.
 */
export class StatementExtractionError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'StatementExtractionError';
  }
}
