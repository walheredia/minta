import type { Prisma } from '../generated/prisma/client.js';
import type { PrismaService } from '../prisma/prisma.service.js';

/** Anything that can run Prisma queries: the client itself or an open transaction. */
export type PrismaExecutor = Prisma.TransactionClient | PrismaService;

/** The id of the one Household the User belongs to (ADR 0005). */
export async function householdIdOf(db: PrismaExecutor, userId: string): Promise<string> {
  const membership = await db.householdMember.findUniqueOrThrow({
    where: { userId },
    select: { householdId: true },
  });
  return membership.householdId;
}
