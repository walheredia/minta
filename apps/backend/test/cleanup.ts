import { PrismaService } from './../src/prisma/prisma.service.js';

/**
 * Removes every test user whose email contains `emailFragment`, together with
 * everything hanging off them (expenses, refresh tokens, their Households).
 */
export async function deleteTestUsers(prisma: PrismaService, emailFragment: string) {
  const userWhere = { email: { contains: emailFragment } };
  const households = await prisma.household.findMany({
    where: { members: { some: { user: userWhere } } },
    select: { id: true },
  });
  const householdIds = households.map((household) => household.id);

  const inHouseholds = { householdId: { in: householdIds } };

  // Statement Import data, children before parents.
  await prisma.statementLine.deleteMany({ where: { statementImport: inHouseholds } });
  await prisma.expense.deleteMany({
    where: { OR: [{ user: userWhere }, inHouseholds] },
  });
  await prisma.upcomingInstallment.deleteMany({ where: inHouseholds });
  await prisma.merchantRule.deleteMany({ where: inHouseholds });
  await prisma.card.deleteMany({ where: { cardAccount: inHouseholds } });
  await prisma.cardAccount.deleteMany({ where: inHouseholds });
  await prisma.cardholder.deleteMany({ where: inHouseholds });
  await prisma.statementImport.deleteMany({ where: inHouseholds });

  await prisma.householdExpenseCategory.deleteMany({ where: inHouseholds });
  await prisma.refreshToken.deleteMany({ where: { user: userWhere } });
  await prisma.householdMember.deleteMany({ where: { householdId: { in: householdIds } } });
  await prisma.household.deleteMany({ where: { id: { in: householdIds } } });
  await prisma.user.deleteMany({ where: userWhere });
}
