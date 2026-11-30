import { NotFoundException } from '@nestjs/common';
import type { Prisma } from '../generated/prisma/client.js';
import { householdIdOf, type PrismaExecutor } from '../households/household-of.js';

type ImportArgs = Pick<Prisma.StatementImportFindFirstArgs, 'select' | 'include'>;

/**
 * The requester's Household and one of its Statement Imports, shaped by
 * `args` (a `select` or an `include`). Another Household's import, or one
 * that doesn't exist, is a 404.
 */
export async function householdImportOr404<A extends ImportArgs>(
  db: PrismaExecutor,
  userId: string,
  id: string,
  args: A,
): Promise<{ householdId: string; statementImport: Prisma.StatementImportGetPayload<A> }> {
  const householdId = await householdIdOf(db, userId);
  const statementImport = await db.statementImport.findFirst({ ...args, where: { id, householdId } });
  if (!statementImport) throw new NotFoundException();
  return { householdId, statementImport: statementImport as Prisma.StatementImportGetPayload<A> };
}
