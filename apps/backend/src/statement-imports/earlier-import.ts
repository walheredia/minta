import type { Prisma } from '../generated/prisma/client.js';

/**
 * Imports that still stand for their Statement: neither FAILED nor undone.
 * Only these block importing the same file or Statement again (spec,
 * "Duplicate file" and "Duplicate Statement").
 */
export const liveImport = {
  status: { not: 'FAILED' },
  undoneAt: null,
} as const satisfies Prisma.StatementImportWhereInput;

const dayAndMonth = new Intl.DateTimeFormat('es-AR', {
  timeZone: 'America/Argentina/Buenos_Aires',
  day: '2-digit',
  month: '2-digit',
});

/** Why a Statement can't be imported again, naming the earlier import. */
export function alreadyImportedMessage(earlier: { status: string; createdAt: Date }): string {
  if (earlier.status === 'PROCESSING' || earlier.status === 'NEEDS_PASSWORD') {
    return 'Ya estás importando este resumen.';
  }
  return `Este resumen ya lo importaste el ${dayAndMonth.format(earlier.createdAt)}.`;
}
