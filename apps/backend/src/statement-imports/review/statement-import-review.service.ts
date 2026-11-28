import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { ExpenseCategoriesService } from '../../expense-categories/expense-categories.service.js';
import { householdIdOf } from '../../households/household-of.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { statementImportWithResult, toStatementImportResponse } from '../statement-import-response.js';
import { rememberMerchantRule } from './merchant-rules.js';
import { resolveDuplicates } from './review-duplicates.js';
import type { ReviewImportDto } from './review-import.schema.js';
import { completeIfReviewed } from './review-status.js';

/**
 * The review of a Statement Import (spec, "Revisión de importación"): the
 * User classifies its Pending Review Expenses one Merchant group at a time,
 * overrides single lines, and decides whether each group's category becomes
 * the Household's Merchant Rule, and settles possible duplicates of
 * hand-entered Expenses.
 */
@Injectable()
export class StatementImportReviewService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly categories: ExpenseCategoriesService,
  ) {}

  /**
   * Applies a batch of group decisions in one transaction. Every Expense the
   * batch classifies stops being pending; groups not sent stay pending
   * ("Dejar para después"). Returns the import as `GET /:id` would.
   */
  async review(userId: string, id: string, dto: ReviewImportDto) {
    const householdId = await householdIdOf(this.prisma, userId);
    const statementImport = await this.prisma.statementImport.findFirst({
      where: { id, householdId, undoneAt: null },
      select: { status: true },
    });
    if (!statementImport) throw new NotFoundException();
    if (statementImport.status !== 'READY_FOR_REVIEW') {
      throw new ConflictException('Esta importación no tiene nada para revisar.');
    }

    await this.prisma.$transaction(async (tx) => {
      for (const group of dto.groups) {
        const columns = await this.categories.resolveForExpense(tx, userId, group.category);
        const where = { statementImportId: id, merchantKey: group.merchantKey, pendingReview: true };
        const members = await tx.expense.findMany({ where, select: { id: true } });
        const memberIds = new Set(members.map((member) => member.id));

        await tx.expense.updateMany({ where, data: { ...columns, pendingReview: false } });

        for (const override of group.overrides) {
          if (!memberIds.has(override.expenseId)) {
            throw new BadRequestException('Uno de los gastos no es de este comercio en esta importación.');
          }
          const overrideColumns = await this.categories.resolveForExpense(tx, userId, override.category);
          await tx.expense.update({ where: { id: override.expenseId }, data: overrideColumns });
        }

        // A group without a Merchant key mixes unidentified Merchants: it
        // never becomes a rule.
        if (group.remember && group.merchantKey !== null) {
          await rememberMerchantRule(tx, { householdId, merchantKey: group.merchantKey, userId, columns });
        }
      }

      await resolveDuplicates(tx, id, dto.duplicates);
      await completeIfReviewed(tx, id);
    });

    const reviewed = await this.prisma.statementImport.findUniqueOrThrow({
      where: { id },
      ...statementImportWithResult,
    });
    return toStatementImportResponse(reviewed);
  }
}
