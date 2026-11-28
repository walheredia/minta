import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { PrismaModule } from '../prisma/prisma.module.js';
import { CardAccountsController, CardholdersController } from './card-accounts.controller.js';
import { CardAccountsService } from './card-accounts.service.js';

/** The Tarjetas screen: Card Accounts, Cardholders and what's committed. */
@Module({
  imports: [PrismaModule, AuthModule],
  controllers: [CardAccountsController, CardholdersController],
  providers: [CardAccountsService],
})
export class CardAccountsModule {}
