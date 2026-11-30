import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Currency, Prisma } from '../generated/prisma/client.js';
import { ExpenseCategoriesService } from '../expense-categories/expense-categories.service.js';
import { displayName } from '../households/display-name.js';
import { householdIdOf } from '../households/household-of.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { rememberMerchantRule } from '../statement-imports/review/merchant-rules.js';
import { completeIfReviewed } from '../statement-imports/review/review-status.js';
import { CreateExpenseDto } from './create-expense.schema.js';
import { UpdateExpenseDto } from './update-expense.schema.js';
import { encodeCursor } from './list-expenses.schema.js';
import type { ExpenseCursor } from './list-expenses.schema.js';
import { currentCalendarMonth, formatCalendarMonth } from './expense-summary.schema.js';
import type { CalendarMonth } from './expense-summary.schema.js';

const categorySelect = { select: { id: true, name: true } } as const;

const expenseWithRelations = {
  include: {
    systemCategory: categorySelect,
    householdCategory: categorySelect,
    user: { select: { id: true, name: true, email: true } },
    cardholder: { select: { id: true, name: true, userId: true } },
    statementLine: { select: { installmentNumber: true, installmentCount: true } },
  },
} satisfies Prisma.ExpenseDefaultArgs;

type ExpenseWithRelations = Prisma.ExpenseGetPayload<typeof expenseWithRelations>;

/**
 * API shape of an Expense: the category, the recorder and, for imported
 * Expenses, the Cardholder, Merchant and installment are embedded; FK
 * columns (category ids, userId, householdId, cardholderId) are not exposed.
 * `cardholder.userId` is the User the Cardholder is linked to, if any, so the
 * client can tell the viewer's own card spending apart.
 */
function toExpenseResponse(expense: ExpenseWithRelations) {
  const {
    systemCategory,
    householdCategory,
    user,
    cardholder,
    statementLine,
    merchantKey,
    merchantName,
    systemCategoryId: _systemCategoryId,
    householdCategoryId: _householdCategoryId,
    userId: _userId,
    householdId: _householdId,
    cardholderId: _cardholderId,
    ...rest
  } = expense;
  const category = systemCategory
    ? { ...systemCategory, source: 'SYSTEM' as const }
    : { ...householdCategory!, source: 'HOUSEHOLD' as const };
  const installment =
    statementLine?.installmentNumber != null && statementLine.installmentCount != null
      ? { number: statementLine.installmentNumber, count: statementLine.installmentCount }
      : null;
  return {
    ...rest,
    category,
    recordedBy: { id: user.id, name: displayName(user) },
    cardholder,
    merchant: merchantName ? { key: merchantKey, name: merchantName } : null,
    installment,
  };
}

/**
 * Every Expense belongs to the recording User's Household and every member
 * can see, edit and delete it (ADR 0006). `userId` only records who entered
 * it. Any client-supplied `householdId` or `userId` is ignored.
 */
@Injectable()
export class ExpensesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly categories: ExpenseCategoriesService,
  ) {}

  async create(userId: string, dto: CreateExpenseDto) {
    const expense = await this.prisma.$transaction(async (tx) => {
      const householdId = await householdIdOf(tx, userId);
      const categoryColumns = await this.categories.resolveForExpense(
        tx,
        userId,
        dto.category,
      );

      return tx.expense.create({
        data: {
          amount: dto.amount,
          currency: dto.currency,
          detail: dto.detail ?? null,
          occurredAt: dto.occurredAt,
          householdId,
          userId,
          ...categoryColumns,
        },
        ...expenseWithRelations,
      });
    });

    return toExpenseResponse(expense);
  }

  /**
   * A page of the Household's Expenses, newest first (ties by id, also
   * descending); optionally only the Pending Review ones. A page starts
   * strictly after `cursor`, so Expenses recorded meanwhile never repeat or
   * skip one in the pages that follow. The `(householdId, occurredAt)` index
   * serves it: InnoDB appends the primary key to secondary indexes.
   */
  async findPageForHousehold(
    userId: string,
    { limit, cursor, pendingReview }: { limit: number; cursor?: ExpenseCursor; pendingReview?: boolean },
  ) {
    const householdId = await householdIdOf(this.prisma, userId);
    const after: Prisma.ExpenseWhereInput = cursor
      ? {
          OR: [
            { occurredAt: { lt: cursor.occurredAt } },
            { occurredAt: cursor.occurredAt, id: { lt: cursor.id } },
          ],
        }
      : {};
    // One extra row tells whether another page exists.
    const rows = await this.prisma.expense.findMany({
      where: { householdId, ...(pendingReview ? { pendingReview: true } : {}), ...after },
      orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
      ...expenseWithRelations,
    });

    const items = rows.slice(0, limit);
    const last = items.at(-1);
    return {
      items: items.map(toExpenseResponse),
      nextCursor: rows.length > limit && last ? encodeCursor(last) : null,
    };
  }

  /**
   * The Gastos summary: per Currency, the month's total and count (never
   * summed or converted into one another, ADR 0002), plus how many Expenses
   * the Household has in all. Months are calendar months in UTC, as Expense
   * dates are stored at UTC midnight. The response names the month as `YYYY-MM`.
   */
  async monthlySummary(userId: string, { year, month }: CalendarMonth = currentCalendarMonth()) {
    const householdId = await householdIdOf(this.prisma, userId);
    const occurredAt = {
      gte: new Date(Date.UTC(year, month - 1, 1)),
      lt: new Date(Date.UTC(year, month, 1)),
    };
    const [totalCount, perCurrency] = await Promise.all([
      this.prisma.expense.count({ where: { householdId } }),
      this.prisma.expense.groupBy({
        by: ['currency'],
        where: { householdId, occurredAt },
        _sum: { amount: true },
        _count: { _all: true },
      }),
    ]);
    const forCurrency = (currency: Currency) => {
      const row = perCurrency.find((group) => group.currency === currency);
      return {
        total: (row?._sum.amount ?? new Prisma.Decimal(0)).toFixed(2),
        count: row?._count._all ?? 0,
      };
    };
    return {
      month: formatCalendarMonth({ year, month }),
      totalCount,
      currencies: { ARS: forCurrency(Currency.ARS), USD: forCurrency(Currency.USD) },
    };
  }

  /**
   * For the "Tenés N gastos por revisar" notice: how many of the Household's
   * Expenses are Pending Review, and the oldest import that still has some,
   * which the notice links to.
   */
  async pendingReviewCount(userId: string) {
    const householdId = await householdIdOf(this.prisma, userId);
    const where = { householdId, pendingReview: true };
    const [count, oldest] = await Promise.all([
      this.prisma.expense.count({ where }),
      this.prisma.statementImport.findFirst({
        where: { householdId, undoneAt: null, expenses: { some: { pendingReview: true } } },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        select: { id: true },
      }),
    ]);
    return { count, statementImportId: oldest?.id ?? null };
  }

  /**
   * Scoped to the requester's Household: another Household's Expense is
   * treated as if it didn't exist (404, not 403) so its existence is never
   * confirmed to an outsider.
   */
  private async findInHouseholdOrThrow(userId: string, id: string) {
    const householdId = await householdIdOf(this.prisma, userId);
    const expense = await this.prisma.expense.findFirst({
      where: { id, householdId },
    });

    if (!expense) {
      throw new NotFoundException();
    }

    return expense;
  }

  /**
   * Choosing a category reviews a Pending Review Expense (and completes its
   * import once nothing else is pending). `rememberForMerchant` turns the
   * resulting category into the Household's Merchant Rule; only imported
   * Expenses have a Merchant to remember.
   */
  async update(userId: string, id: string, dto: UpdateExpenseDto) {
    const current = await this.findInHouseholdOrThrow(userId, id);
    if (dto.rememberForMerchant && !current.merchantKey) {
      throw new BadRequestException('Solo se puede recordar el comercio de un gasto importado.');
    }

    const expense = await this.prisma.$transaction(async (tx) => {
      const categoryColumns = dto.category
        ? await this.categories.resolveForExpense(tx, userId, dto.category)
        : {};

      const updated = await tx.expense.update({
        where: { id },
        data: {
          amount: dto.amount,
          currency: dto.currency,
          detail: dto.detail,
          occurredAt: dto.occurredAt,
          ...categoryColumns,
          ...(dto.category ? { pendingReview: false } : {}),
        },
        ...expenseWithRelations,
      });

      if (dto.rememberForMerchant && current.merchantKey) {
        await rememberMerchantRule(tx, {
          householdId: current.householdId,
          merchantKey: current.merchantKey,
          userId,
          columns: {
            systemCategoryId: updated.systemCategoryId,
            householdCategoryId: updated.householdCategoryId,
          },
        });
      }
      if (dto.category && current.statementImportId) {
        await completeIfReviewed(tx, current.statementImportId);
      }
      return updated;
    });

    return toExpenseResponse(expense);
  }

  async remove(userId: string, id: string) {
    await this.findInHouseholdOrThrow(userId, id);

    // Deleting either side of a possible duplicate drops the pair, which may
    // leave its import with nothing to review.
    await this.prisma.$transaction(async (tx) => {
      const duplicates = await tx.possibleDuplicate.findMany({
        where: { OR: [{ manualExpenseId: id }, { importedExpenseId: id }] },
        select: { statementImportId: true },
      });
      await tx.expense.delete({ where: { id } });
      for (const statementImportId of new Set(duplicates.map((duplicate) => duplicate.statementImportId))) {
        await completeIfReviewed(tx, statementImportId);
      }
    });
  }
}
