import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import { displayName } from '../households/display-name.js';
import { householdIdOf } from '../households/household-of.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { cardAccountDisplayName } from '../statement-imports/statement-import-response.js';
import {
  toUpcomingInstallmentResponse,
  upcomingInstallmentOrder,
} from '../statement-imports/upcoming-installment-response.js';
import {
  accountCommitments,
  balanceDue,
  householdCommitment,
  missingStatementMonth,
  startOfMonth,
  todayInArgentina,
  type CommitmentStatement,
} from './commitment.js';
import type { StatementPaymentDto, UpdateCardAccountDto, UpdateCardholderDto } from './card-accounts.schema.js';

/** How many Statements each Card Account lists. */
const RECENT_STATEMENTS = 3;

/** Imports whose Statement stands: read, and not undone. */
const standingStatement = {
  status: { in: ['READY_FOR_REVIEW', 'COMPLETED'] },
  undoneAt: null,
  closingDate: { not: null },
} satisfies Prisma.StatementImportWhereInput;

/** What the Commitment reads from a Statement Import. */
const commitmentSelect = {
  id: true,
  closingDate: true,
  dueDate: true,
  upcomingInstallmentTotals: true,
  declaredBalanceDueArs: true,
  declaredBalanceDueUsd: true,
  declaredPreviousBalanceArs: true,
  declaredPreviousBalanceUsd: true,
  declaredPaymentsArs: true,
  declaredPaymentsUsd: true,
  extractedChargesArs: true,
  extractedChargesUsd: true,
  payment: { select: { amountArs: true, amountUsd: true, kind: true, paidOn: true } },
} satisfies Prisma.StatementImportSelect;

type PaymentRow = { amountArs: Prisma.Decimal | null; amountUsd: Prisma.Decimal | null; kind: 'FULL' | 'PARTIAL'; paidOn: Date };

function toPaymentResponse(payment: PaymentRow) {
  return {
    amountArs: payment.amountArs?.toFixed(2) ?? null,
    amountUsd: payment.amountUsd?.toFixed(2) ?? null,
    kind: payment.kind,
    paidOn: isoDate(payment.paidOn)!,
  };
}

type CommitmentRow = Prisma.StatementImportGetPayload<{ select: typeof commitmentSelect }>;

function toCommitmentStatement(row: CommitmentRow): CommitmentStatement {
  return {
    id: row.id,
    closingDate: row.closingDate!,
    dueDate: row.dueDate,
    upcomingInstallmentTotals: row.upcomingInstallmentTotals,
    balanceDue: { ARS: row.declaredBalanceDueArs, USD: row.declaredBalanceDueUsd },
    previousBalance: { ARS: row.declaredPreviousBalanceArs, USD: row.declaredPreviousBalanceUsd },
    payments: { ARS: row.declaredPaymentsArs, USD: row.declaredPaymentsUsd },
    extractedCharges: { ARS: row.extractedChargesArs, USD: row.extractedChargesUsd },
    payment: row.payment ? { amounts: { ARS: row.payment.amountArs, USD: row.payment.amountUsd } } : null,
  };
}

function balanceDueOf(statement: CommitmentStatement) {
  const amountIn = (currency: 'ARS' | 'USD') => {
    const amount = balanceDue(statement, currency);
    return amount?.greaterThan(0) ? amount.toFixed(2) : null;
  };
  return { ARS: amountIn('ARS'), USD: amountIn('USD') };
}

const userSelect = { select: { id: true, name: true, email: true } } as const;

function isoDate(date: Date | null): string | null {
  return date ? date.toISOString().slice(0, 10) : null;
}

function toCardholderResponse(cardholder: {
  id: string;
  name: string;
  user: { id: string; name: string | null; email: string } | null;
}) {
  return {
    id: cardholder.id,
    name: cardholder.name,
    user: cardholder.user ? { id: cardholder.user.id, name: displayName(cardholder.user) } : null,
  };
}

@Injectable()
export class CardAccountsService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * The Tarjetas screen: the Household's Card Accounts with their Cards,
   * recent Statements, Cuotas pendientes, month-by-month Commitment and a
   * Statement that closed without being imported; the Household's
   * Commitment; its Cardholders, and its Users (to link Cardholders to).
   */
  async findAll(userId: string) {
    const householdId = await householdIdOf(this.prisma, userId);
    const today = todayInArgentina();

    const [accounts, dueFromThisMonth, cardholders, members] = await Promise.all([
      this.prisma.cardAccount.findMany({
        where: { householdId },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        include: {
          cards: {
            orderBy: [{ additional: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
            include: { cardholder: { select: { id: true, name: true } } },
          },
          statementImports: {
            where: standingStatement,
            orderBy: [{ closingDate: 'desc' }, { createdAt: 'desc' }],
            take: RECENT_STATEMENTS,
            select: commitmentSelect,
          },
          upcomingInstallments: {
            where: { status: { in: ['PENDING', 'MISSING'] } },
            orderBy: upcomingInstallmentOrder,
          },
        },
      }),
      // Statements due from this month on, which the recent ones may not cover.
      this.prisma.statementImport.findMany({
        where: { ...standingStatement, householdId, dueDate: { gte: startOfMonth(today) } },
        select: { ...commitmentSelect, cardAccountId: true },
      }),
      this.prisma.cardholder.findMany({
        where: { householdId },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        select: { id: true, name: true, user: userSelect },
      }),
      this.prisma.householdMember.findMany({
        where: { householdId },
        orderBy: [{ joinedAt: 'asc' }, { id: 'asc' }],
        select: { user: userSelect },
      }),
    ]);

    const cardAccounts = accounts.map((account) => {
      const statements = new Map<string, CommitmentRow>();
      for (const row of [...account.statementImports, ...dueFromThisMonth.filter((row) => row.cardAccountId === account.id)]) {
        statements.set(row.id, row);
      }
      const newestFirst = [...statements.values()]
        .map(toCommitmentStatement)
        .sort((a, b) => b.closingDate.getTime() - a.closingDate.getTime());
      const commitments = accountCommitments(
        today,
        newestFirst,
        account.upcomingInstallments.filter((upcoming) => upcoming.status === 'PENDING'),
      );
      return {
        id: account.id,
        alias: account.alias,
        /** The alias, else issuer and network ("Visa BBVA"). */
        displayName: cardAccountDisplayName(account),
        issuer: account.issuer,
        accountSuffix: account.accountSuffix,
        cards: account.cards.map((card) => ({
          id: card.id,
          label: card.label,
          network: card.network,
          lastFour: card.lastFour,
          additional: card.additional,
          cardholder: card.cardholder,
        })),
        recentStatements: account.statementImports.map((statement) => ({
          id: statement.id,
          closingDate: isoDate(statement.closingDate),
          dueDate: isoDate(statement.dueDate),
          /** What it asks for per Currency (printed, else derived); a full payment starts from it. */
          balanceDue: balanceDueOf(toCommitmentStatement(statement)),
          payment: statement.payment ? toPaymentResponse(statement.payment) : null,
        })),
        commitments,
        /** The closing month ("YYYY-MM") of a Statement that should have closed and wasn't imported. */
        missingStatementMonth: missingStatementMonth(today, newestFirst[0]?.closingDate ?? null),
        upcomingInstallments: account.upcomingInstallments.map(toUpcomingInstallmentResponse),
      };
    });

    return {
      commitment: householdCommitment(
        today,
        cardAccounts.map((account) => account.commitments),
      ),
      cardAccounts,
      cardholders: cardholders.map(toCardholderResponse),
      members: members.map(({ user }) => ({ id: user.id, name: displayName(user) })),
    };
  }

  /** A completed, not-undone Statement of the User's Household (the only ones a payment goes on), or a 404. */
  private async payableStatementOr404(userId: string, id: string) {
    const householdId = await householdIdOf(this.prisma, userId);
    const statement = await this.prisma.statementImport.findFirst({
      where: { ...standingStatement, status: 'COMPLETED', id, householdId },
      select: { id: true },
    });
    if (!statement) throw new NotFoundException();
  }

  /** Records a Statement's Statement Payment, or replaces it (ADR 0009). Never an Expense. */
  async recordPayment(userId: string, id: string, dto: StatementPaymentDto) {
    await this.payableStatementOr404(userId, id);
    const data = {
      amountArs: dto.amountArs,
      amountUsd: dto.amountUsd,
      kind: dto.kind,
      paidOn: new Date(`${dto.paidOn}T00:00:00Z`),
      recordedByUserId: userId,
    };
    const payment = await this.prisma.statementPayment.upsert({
      where: { statementImportId: id },
      create: { statementImportId: id, ...data },
      update: data,
    });
    return toPaymentResponse(payment);
  }

  async removePayment(userId: string, id: string): Promise<void> {
    await this.payableStatementOr404(userId, id);
    await this.prisma.statementPayment.deleteMany({ where: { statementImportId: id } });
  }

  async updateCardAccount(userId: string, id: string, dto: UpdateCardAccountDto) {
    const householdId = await householdIdOf(this.prisma, userId);
    const account = await this.prisma.cardAccount.findFirst({ where: { id, householdId }, select: { id: true } });
    if (!account) throw new NotFoundException();
    return this.prisma.cardAccount.update({
      where: { id },
      data: { alias: dto.alias },
      select: { id: true, alias: true },
    });
  }

  /**
   * Renames a Cardholder and links it to (or unlinks it from) a User of the
   * same Household. The name printed on Statements stays its matching key,
   * so the next Statement still finds it.
   */
  async updateCardholder(userId: string, id: string, dto: UpdateCardholderDto) {
    const householdId = await householdIdOf(this.prisma, userId);
    const cardholder = await this.prisma.cardholder.findFirst({ where: { id, householdId }, select: { id: true } });
    if (!cardholder) throw new NotFoundException();

    if (dto.userId) {
      const member = await this.prisma.householdMember.findFirst({
        where: { userId: dto.userId, householdId },
        select: { id: true },
      });
      if (!member) throw new BadRequestException('Esa persona no es parte de tu hogar.');
      const linked = await this.prisma.cardholder.findFirst({
        where: { householdId, userId: dto.userId, id: { not: id } },
        select: { name: true },
      });
      if (linked) {
        throw new ConflictException(`Esa persona ya está vinculada a ${linked.name}.`);
      }
    }

    const updated = await this.prisma.cardholder.update({
      where: { id },
      data: { name: dto.name, userId: dto.userId },
      select: { id: true, name: true, user: userSelect },
    });
    return toCardholderResponse(updated);
  }
}
