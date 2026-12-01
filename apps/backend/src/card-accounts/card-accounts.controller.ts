import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Put, Req, UseGuards } from '@nestjs/common';
import { AuthGuard } from '../auth/auth.guard.js';
import type { RequestWithUser } from '../auth/auth.guard.js';
import { CardAccountsService } from './card-accounts.service.js';
import {
  updateCardAccountSchema,
  updateCardholderSchema,
  statementPaymentSchema,
  type StatementPaymentDto,
  type UpdateCardAccountDto,
  type UpdateCardholderDto,
} from './card-accounts.schema.js';

@Controller('card-accounts')
@UseGuards(AuthGuard)
export class CardAccountsController {
  constructor(private readonly cardAccounts: CardAccountsService) {}

  @Get()
  findAll(@Req() request: RequestWithUser) {
    return this.cardAccounts.findAll(request.user!.id);
  }

  @Patch(':id')
  update(
    @Param('id') id: string,
    @Body({ schema: updateCardAccountSchema }) dto: UpdateCardAccountDto,
    @Req() request: RequestWithUser,
  ) {
    return this.cardAccounts.updateCardAccount(request.user!.id, id, dto);
  }
}

@Controller('cardholders')
@UseGuards(AuthGuard)
export class CardholdersController {
  constructor(private readonly cardAccounts: CardAccountsService) {}

  @Patch(':id')
  update(
    @Param('id') id: string,
    @Body({ schema: updateCardholderSchema }) dto: UpdateCardholderDto,
    @Req() request: RequestWithUser,
  ) {
    return this.cardAccounts.updateCardholder(request.user!.id, id, dto);
  }
}

/** A Statement's Statement Payment (ADR 0009), addressed by its Statement Import. */
@Controller('statement-imports/:id/payment')
@UseGuards(AuthGuard)
export class StatementPaymentsController {
  constructor(private readonly cardAccounts: CardAccountsService) {}

  /** Records the payment, or replaces the one recorded. */
  @Put()
  @HttpCode(200)
  record(
    @Param('id') id: string,
    @Body({ schema: statementPaymentSchema }) dto: StatementPaymentDto,
    @Req() request: RequestWithUser,
  ) {
    return this.cardAccounts.recordPayment(request.user!.id, id, dto);
  }

  @Delete()
  @HttpCode(204)
  async remove(@Param('id') id: string, @Req() request: RequestWithUser) {
    await this.cardAccounts.removePayment(request.user!.id, id);
  }
}
