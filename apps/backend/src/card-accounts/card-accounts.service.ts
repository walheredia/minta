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
import { nextStatementCommitment, overallCommitment } from './commitment.js';
import type { UpdateCardAccountDto, UpdateCardholderDto } from './card-accounts.schema.js';

/** How many Statements each Card Account lists. */
const RECENT_STATEMENTS = 3;

/** Imports whose Statement stands: read, and not undone. */
const standingStatement = {
  status: { in: ['READY_FOR_REVIEW', 'COMPLETED'] },
  undoneAt: null,
  closingDate: { not: null },
} satisfies Prisma.StatementImportWhereInput;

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
   * recent Statements, Cuotas pendientes and next-Statement commitment, the
   * overall commitment per Currency, its Cardholders, and its Users (to link
   * Cardholders to).
   */
  async findAll(userId: string) {
    const householdId = await householdIdOf(this.prisma, userId);

    const [accounts, cardholders, members] = await Promise.all([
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
            select: { id: true, closingDate: true, dueDate: true, upcomingInstallmentTotals: true },
          },
          upcomingInstallments: {
            where: { status: { in: ['PENDING', 'MISSING'] } },
            orderBy: upcomingInstallmentOrder,
          },
        },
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
      const [latest] = account.statementImports;
      const nextStatement = nextStatementCommitment(
        latest?.closingDate ? { closingDate: latest.closingDate, upcomingInstallmentTotals: latest.upcomingInstallmentTotals } : null,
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
        })),
        nextStatement,
        upcomingInstallments: account.upcomingInstallments.map(toUpcomingInstallmentResponse),
      };
    });

    return {
      commitment: overallCommitment(cardAccounts.map((account) => account.nextStatement)),
      cardAccounts,
      cardholders: cardholders.map(toCardholderResponse),
      members: members.map(({ user }) => ({ id: user.id, name: displayName(user) })),
    };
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
