import { Module } from '@nestjs/common';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { AuthModule } from './auth/auth.module.js';
import { CardAccountsModule } from './card-accounts/card-accounts.module.js';
import { ExpenseCategoriesModule } from './expense-categories/expense-categories.module.js';
import { ExpensesModule } from './expenses/expenses.module.js';
import { PrismaModule } from './prisma/prisma.module.js';
import { StatementImportsModule } from './statement-imports/statement-imports.module.js';

@Module({
  imports: [
    PrismaModule,
    AuthModule,
    ExpenseCategoriesModule,
    ExpensesModule,
    StatementImportsModule,
    CardAccountsModule,
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
