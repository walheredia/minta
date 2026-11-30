import { Body, Controller, Get, Param, Patch, Req, UseGuards } from '@nestjs/common';
import { AuthGuard } from '../auth/auth.guard.js';
import type { RequestWithUser } from '../auth/auth.guard.js';
import { CardAccountsService } from './card-accounts.service.js';
import {
  updateCardAccountSchema,
  updateCardholderSchema,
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
