import { alreadyImportedMessage, liveImport } from '../earlier-import.js';
import type { CardsStep } from './import-context.js';
import { ImportFailure } from './import-failure.js';

/**
 * Pipeline step 6: a Statement whose Card Account and closing date match a
 * live import (not FAILED, not undone) was already imported, even from
 * another file. It runs inside the import's transaction, right after the Card
 * Account is known, and locks that Card Account's row so two imports of the
 * same Statement running in parallel can't both pass. The failure rolls the
 * transaction back and spends quota: the Statement was read.
 */
export async function refuseDuplicateStatement({ tx, context, extraction, cards }: CardsStep): Promise<void> {
  const { cardAccountId } = cards;
  await tx.$queryRaw`SELECT id FROM CardAccount WHERE id = ${cardAccountId} FOR UPDATE`;

  const earlier = await tx.statementImport.findFirst({
    where: {
      id: { not: context.importId },
      cardAccountId,
      closingDate: new Date(`${extraction.statement.closingDate}T00:00:00.000Z`),
      ...liveImport,
    },
    orderBy: { createdAt: 'asc' },
    select: { status: true, createdAt: true },
  });
  if (earlier) throw new ImportFailure(alreadyImportedMessage(earlier), true);
}
