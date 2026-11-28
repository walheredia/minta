import type { PrismaExecutor } from '../../households/household-of.js';
import type { StatementImportStatus } from '../../generated/prisma/client.js';

/**
 * Why an import ended FAILED, in the words the User reads on its status card,
 * and whether that failure spends the Household's monthly quota (failures on
 * Minta's or the API's side, and files that aren't Statements, don't).
 */
export class ImportFailure extends Error {
  constructor(
    readonly reason: string,
    readonly countsAgainstQuota: boolean,
  ) {
    super(reason);
    this.name = 'ImportFailure';
  }
}

export const FAILURE_REASONS = {
  notAStatement:
    'Este archivo no parece un resumen de tarjeta. Subí el PDF del resumen que te manda el banco.',
  mixedScreenshots: 'Estas capturas son de resúmenes distintos: importalas por separado.',
  unreadable: 'No pudimos leer el resumen. Probá otra vez en un rato.',
  interrupted: 'La importación se interrumpió. Volvé a subir el resumen.',
  /** An import whose encrypted PDF is no longer held in memory. */
  passwordPdfGone: 'Pasó mucho tiempo sin la contraseña y no guardamos el PDF. Subilo otra vez.',
} as const;

/** The columns that mark an import FAILED for `failure`. */
export function failedImportData(failure: ImportFailure) {
  return {
    status: 'FAILED' as const,
    failureReason: failure.reason,
    failureCountsAgainstQuota: failure.countsAgainstQuota,
    finishedAt: new Date(),
  };
}

/**
 * Marks imports FAILED: one by id, or every one in `from` when no id is
 * given. With `from`, only imports still in one of those statuses change,
 * so a failure never overwrites an import that moved on meanwhile.
 */
export async function failImports(
  db: PrismaExecutor,
  failure: ImportFailure,
  { id, from }: { id: string; from?: StatementImportStatus[] } | { id?: undefined; from: StatementImportStatus[] },
): Promise<number> {
  const { count } = await db.statementImport.updateMany({
    where: { ...(id !== undefined && { id }), ...(from && { status: { in: from } }) },
    data: failedImportData(failure),
  });
  return count;
}
