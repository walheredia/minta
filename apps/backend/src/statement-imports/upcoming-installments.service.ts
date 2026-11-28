import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { householdIdOf } from '../households/household-of.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { toUpcomingInstallmentResponse, upcomingInstallmentOrder } from './upcoming-installment-response.js';

/**
 * The Household's Upcoming Installments ("Cuotas pendientes") still to be
 * billed: PENDING ones and the MISSING ones waiting to be dismissed. Billed
 * and dismissed ones are history and aren't listed.
 */
@Injectable()
export class UpcomingInstallmentsService {
  constructor(private readonly prisma: PrismaService) {}

  async findAll(userId: string) {
    const householdId = await householdIdOf(this.prisma, userId);
    const upcoming = await this.prisma.upcomingInstallment.findMany({
      where: { householdId, status: { in: ['PENDING', 'MISSING'] } },
      orderBy: upcomingInstallmentOrder,
    });
    return upcoming.map(toUpcomingInstallmentResponse);
  }

  /**
   * "Descartar": the User says it will never be billed (a cancelled
   * purchase). It leaves the list and the computed commitment. Another
   * Household's Upcoming Installment is a 404.
   */
  async dismiss(userId: string, id: string) {
    const householdId = await householdIdOf(this.prisma, userId);
    const upcoming = await this.prisma.upcomingInstallment.findFirst({
      where: { id, householdId },
      select: { status: true },
    });
    if (!upcoming) throw new NotFoundException();
    if (upcoming.status !== 'PENDING' && upcoming.status !== 'MISSING') {
      throw new ConflictException('Esta cuota ya no está pendiente.');
    }
    const dismissed = await this.prisma.upcomingInstallment.update({
      where: { id },
      data: { status: 'DISMISSED' },
    });
    return toUpcomingInstallmentResponse(dismissed);
  }
}
