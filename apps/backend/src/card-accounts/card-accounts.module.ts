import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { PrismaModule } from '../prisma/prisma.module.js';
import { CardAccountsController, CardholdersController, StatementPaymentsController } from './card-accounts.controller.js';
import { CardAccountsService } from './card-accounts.service.js';

/** The Tarjetas screen: Card Accounts, Cardholders, the Commitment and Statement Payments. */
@Module({
  imports: [PrismaModule, AuthModule],
  controllers: [CardAccountsController, CardholdersController, StatementPaymentsController],
  providers: [CardAccountsService],
})
export class CardAccountsModule {}
