import type { Prisma } from '../../generated/prisma/client.js';
import type { CardDirectory } from './cards-step.js';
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

/**
 * What the steps after extraction work with, inside the import's single
 * transaction: the import, the read Statement and, from step 7 on, the
 * Statement's Card Account and Cards.
 */
export interface ImportStep extends Extracted {
  tx: Prisma.TransactionClient;
  context: ImportContext;
}

/** An {@link ImportStep} once step 7 knows the Card Account and its Cards. */
export interface CardsStep extends ImportStep {
  cards: CardDirectory;
}
