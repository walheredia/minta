import type { PrismaExecutor } from '../../households/household-of.js';
import {
  StatementExtractionError,
  type CatalogCategory,
  type StatementExtractor,
  type StatementSource,
} from '../extractor/statement-extractor.js';
import type { Extracted, ImportContext } from './import-context.js';
import { FAILURE_REASONS, ImportFailure } from './import-failure.js';

/** The categories Claude may pick from: System Categories, then the Household's. */
export async function categoryCatalog(
  db: PrismaExecutor,
  householdId: string,
): Promise<CatalogCategory[]> {
  const [system, household] = await Promise.all([
    db.systemExpenseCategory.findMany({ orderBy: [{ groupName: 'asc' }, { name: 'asc' }] }),
    db.householdExpenseCategory.findMany({ where: { householdId }, orderBy: { name: 'asc' } }),
  ]);
  return [
    ...system.map((category) => ({
      id: category.id,
      name: category.name,
      source: 'SYSTEM' as const,
      group: category.groupName,
    })),
    ...household.map((category) => ({
      id: category.id,
      name: category.name,
      source: 'HOUSEHOLD' as const,
      group: null,
    })),
  ];
}

/**
 * Pipeline step 5: read the Statement with the Statement Extractor. Fails
 * the import (without spending quota) when the extractor can't, when the
 * file isn't a card Statement, or when screenshots mix Statements.
 */
export async function extractStatement(
  db: PrismaExecutor,
  extractor: StatementExtractor,
  context: ImportContext,
  source: StatementSource,
): Promise<Extracted> {
  const catalog = await categoryCatalog(db, context.householdId);

  let extraction;
  try {
    extraction = await extractor.extract({ source, catalog });
  } catch (error) {
    if (error instanceof StatementExtractionError) {
      throw new ImportFailure(FAILURE_REASONS.unreadable, false);
    }
    throw error;
  }

  if (extraction.mixedScreenshots) {
    throw new ImportFailure(FAILURE_REASONS.mixedScreenshots, false);
  }
  const { statement } = extraction;
  if (!extraction.isStatement || !statement) {
    throw new ImportFailure(FAILURE_REASONS.notAStatement, false);
  }

  return { extraction: { ...extraction, statement }, catalog };
}
