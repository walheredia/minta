import { Logger } from '@nestjs/common';
import type { PrismaExecutor } from '../../households/household-of.js';
import {
  StatementExtractionError,
  type CatalogCategory,
  type StatementExtractor,
  type StatementSource,
} from '../extractor/statement-extractor.js';
import type { Extracted, ImportContext } from './import-context.js';
import { FAILURE_REASONS, ImportFailure } from './import-failure.js';

const logger = new Logger('StatementExtraction');

/**
 * A log line for why the extractor failed, safe to write: API errors keep
 * their type, status and message; schema errors keep only the paths and
 * codes of the offending fields, never their values (they come from the
 * User's Statement).
 */
export function describeExtractionFailure(
  error: StatementExtractionError,
): string {
  const cause = error.cause as
    | {
        status?: number;
        error?: { error?: { type?: string; message?: string } };
        issues?: { path: PropertyKey[]; code: string }[];
        name?: string;
        message?: string;
      }
    | undefined;
  const parts = [error.message];
  if (cause?.issues) {
    parts.push(
      cause.issues
        .map((issue) => `${issue.path.map(String).join('.')}: ${issue.code}`)
        .join('; '),
    );
  } else if (cause?.status !== undefined) {
    const apiError = cause.error?.error;
    parts.push(
      `${cause.status} ${apiError?.type ?? cause.name ?? ''}: ${apiError?.message ?? cause.message ?? ''}`.trim(),
    );
  } else if (cause) {
    parts.push(cause.name ?? 'Error');
  }
  return parts.join(' | ');
}

/** The categories Claude may pick from: System Categories, then the Household's. */
export async function categoryCatalog(
  db: PrismaExecutor,
  householdId: string,
): Promise<CatalogCategory[]> {
  const [system, household] = await Promise.all([
    db.systemExpenseCategory.findMany({
      orderBy: [{ groupName: 'asc' }, { name: 'asc' }],
    }),
    db.householdExpenseCategory.findMany({
      where: { householdId },
      orderBy: { name: 'asc' },
    }),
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
      logger.error(
        `Statement Import ${context.importId}: ${describeExtractionFailure(error)}`,
      );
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
