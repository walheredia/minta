import { ConflictException, Controller, Get, HttpCode, NotFoundException, Param, Post, Req, UseGuards } from '@nestjs/common';
import { AuthGuard } from '../auth/auth.guard.js';
import type { RequestWithUser } from '../auth/auth.guard.js';
import { householdIdOf } from '../households/household-of.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { toUpcomingInstallmentResponse, upcomingInstallmentOrder } from './upcoming-installment-response.js';

/**
 * The Household's Upcoming Installments ("Cuotas pendientes") still to be
 * billed: PENDING ones and the MISSING ones waiting to be dismissed. Billed
 * and dismissed ones are history and aren't listed.
 */
@Controller('upcoming-installments')
@UseGuards(AuthGuard)
export class UpcomingInstallmentsController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  async findAll(@Req() request: RequestWithUser) {
    const householdId = await householdIdOf(this.prisma, request.user!.id);
    const upcoming = await this.prisma.upcomingInstallment.findMany({
      where: { householdId, status: { in: ['PENDING', 'MISSING'] } },
      orderBy: upcomingInstallmentOrder,
    });
    return upcoming.map(toUpcomingInstallmentResponse);
  }

  /**
   * "Descartar": the User says it will never be billed (a cancelled
   * purchase). It leaves the list and the computed commitment.
   */
  @Post(':id/dismiss')
  @HttpCode(200)
  async dismiss(@Param('id') id: string, @Req() request: RequestWithUser) {
    const householdId = await householdIdOf(this.prisma, request.user!.id);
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
