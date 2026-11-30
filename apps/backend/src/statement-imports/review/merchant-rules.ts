import type { ExpenseCategoryColumns } from '../../expense-categories/expense-categories.service.js';
import type { PrismaExecutor } from '../../households/household-of.js';

/**
 * Merchant Rules: how a Household classifies a Merchant, learnt from its
 * review decisions. Always scoped to one Household; no other Household can
 * read or use them.
 */

/** The Household's rules for the given Merchant keys, by key. */
export async function merchantRulesFor(
  db: PrismaExecutor,
  householdId: string,
  merchantKeys: Iterable<string | null>,
): Promise<Map<string, ExpenseCategoryColumns>> {
  const keys = [...new Set([...merchantKeys].filter((key): key is string => key !== null))];
  if (keys.length === 0) return new Map();

  const rules = await db.merchantRule.findMany({
    where: { householdId, merchantKey: { in: keys } },
    select: { merchantKey: true, systemCategoryId: true, householdCategoryId: true },
  });
  return new Map(
    rules.map(({ merchantKey, systemCategoryId, householdCategoryId }) => [
      merchantKey,
      { systemCategoryId, householdCategoryId },
    ]),
  );
}

/** Creates or updates the Household's rule for a Merchant. */
export async function rememberMerchantRule(
  db: PrismaExecutor,
  rule: { householdId: string; merchantKey: string; userId: string; columns: ExpenseCategoryColumns },
): Promise<void> {
  const { householdId, merchantKey, userId, columns } = rule;
  await db.merchantRule.upsert({
    where: { householdId_merchantKey: { householdId, merchantKey } },
    create: { householdId, merchantKey, updatedByUserId: userId, ...columns },
    update: { updatedByUserId: userId, ...columns },
  });
}
