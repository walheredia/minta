import { Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma } from '../generated/prisma/client.js';
import { ExpenseCategoriesService } from '../expense-categories/expense-categories.service.js';
import { householdIdOf } from '../households/household-of.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { CreateExpenseDto } from './create-expense.schema.js';
import { UpdateExpenseDto } from './update-expense.schema.js';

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
 * How a User is named on an Expense. Users don't give a name when they sign
 * up, so fall back to the local part of their email.
 */
function displayName(user: { name: string | null; email: string }): string {
  const name = user.name?.trim();
  return name ? name : user.email.split('@')[0];
}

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

  /** The Household's Expenses, newest first. */
  async findAllForHousehold(userId: string) {
    const householdId = await householdIdOf(this.prisma, userId);
    const expenses = await this.prisma.expense.findMany({
      where: { householdId },
      orderBy: { occurredAt: 'desc' },
      ...expenseWithRelations,
    });

    return expenses.map(toExpenseResponse);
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

  async update(userId: string, id: string, dto: UpdateExpenseDto) {
    await this.findInHouseholdOrThrow(userId, id);

    const expense = await this.prisma.$transaction(async (tx) => {
      const categoryColumns = dto.category
        ? await this.categories.resolveForExpense(tx, userId, dto.category)
        : {};

      return tx.expense.update({
        where: { id },
        data: {
          amount: dto.amount,
          currency: dto.currency,
          detail: dto.detail,
          occurredAt: dto.occurredAt,
          ...categoryColumns,
        },
        ...expenseWithRelations,
      });
    });

    return toExpenseResponse(expense);
  }

  async remove(userId: string, id: string) {
    await this.findInHouseholdOrThrow(userId, id);

    await this.prisma.expense.delete({ where: { id } });
  }
}
