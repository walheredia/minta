import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '../auth/auth.guard.js';
import type { RequestWithUser } from '../auth/auth.guard.js';
import { createExpenseSchema } from './create-expense.schema.js';
import type { CreateExpenseDto } from './create-expense.schema.js';
import { updateExpenseSchema } from './update-expense.schema.js';
import type { UpdateExpenseDto } from './update-expense.schema.js';
import { expenseSummaryQuerySchema } from './expense-summary.schema.js';
import type { ExpenseSummaryQuery } from './expense-summary.schema.js';
import { listExpensesQuerySchema } from './list-expenses.schema.js';
import type { ListExpensesQuery } from './list-expenses.schema.js';
import { ExpensesService } from './expenses.service.js';

@Controller('expenses')
@UseGuards(AuthGuard)
export class ExpensesController {
  constructor(private readonly expensesService: ExpensesService) {}

  @Post()
  create(@Body({ schema: createExpenseSchema }) dto: CreateExpenseDto, @Req() request: RequestWithUser) {
    return this.expensesService.create(request.user!.id, dto);
  }

  @Get()
  findPage(@Query({ schema: listExpensesQuerySchema }) query: ListExpensesQuery, @Req() request: RequestWithUser) {
    return this.expensesService.findPageForHousehold(request.user!.id, query);
  }

  @Get('summary')
  summary(@Query({ schema: expenseSummaryQuerySchema }) query: ExpenseSummaryQuery, @Req() request: RequestWithUser) {
    return this.expensesService.monthlySummary(request.user!.id, query.month);
  }

  @Get('pending-review/count')
  pendingReviewCount(@Req() request: RequestWithUser) {
    return this.expensesService.pendingReviewCount(request.user!.id);
  }

  @Patch(':id')
  update(
    @Param('id') id: string,
    @Body({ schema: updateExpenseSchema }) dto: UpdateExpenseDto,
    @Req() request: RequestWithUser,
  ) {
    return this.expensesService.update(request.user!.id, id, dto);
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(@Param('id') id: string, @Req() request: RequestWithUser) {
    await this.expensesService.remove(request.user!.id, id);
  }
}
