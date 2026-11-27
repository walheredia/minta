import type {
  ExtractedStatement,
  StatementExtraction,
} from '../extractor/statement-extraction.schema.js';
import type { CatalogCategory } from '../extractor/statement-extractor.js';

/** The import being processed, passed to every pipeline step. */
export interface ImportContext {
  importId: string;
  householdId: string;
  /** Recorded as the Expenses' "recorded by" (ADR 0006). */
  startedByUserId: string;
}

/** An extraction that passed step 5: it is a single card Statement. */
export type ReadStatement = StatementExtraction & { statement: ExtractedStatement };

/** What step 5 hands to the later steps. */
export interface Extracted {
  extraction: ReadStatement;
  /** The catalog Claude chose categories from. */
  catalog: CatalogCategory[];
}
