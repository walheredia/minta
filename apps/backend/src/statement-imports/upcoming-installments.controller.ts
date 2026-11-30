import { Controller, Get, HttpCode, Param, Post, Req, UseGuards } from '@nestjs/common';
import { AuthGuard } from '../auth/auth.guard.js';
import type { RequestWithUser } from '../auth/auth.guard.js';
import { UpcomingInstallmentsService } from './upcoming-installments.service.js';

/** `/api/upcoming-installments`: the Household's "Cuotas pendientes". */
@Controller('upcoming-installments')
@UseGuards(AuthGuard)
export class UpcomingInstallmentsController {
  constructor(private readonly upcomingInstallments: UpcomingInstallmentsService) {}

  @Get()
  findAll(@Req() request: RequestWithUser) {
    return this.upcomingInstallments.findAll(request.user!.id);
  }

  @Post(':id/dismiss')
  @HttpCode(200)
  dismiss(@Param('id') id: string, @Req() request: RequestWithUser) {
    return this.upcomingInstallments.dismiss(request.user!.id, id);
  }
}
