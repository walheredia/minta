import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { ExpenseCategoriesModule } from '../expense-categories/expense-categories.module.js';
import { PrismaModule } from '../prisma/prisma.module.js';
import { ClaudeStatementExtractor } from './extractor/claude-statement-extractor.js';
import { FakeStatementExtractor } from './extractor/fake-statement-extractor.js';
import { STATEMENT_EXTRACTOR, type StatementExtractor } from './extractor/statement-extractor.js';
import { LockedPdfs } from './locked-pdfs.js';
import { StatementImportQuota } from './import-quota.js';
import { StatementImportPipeline } from './pipeline/import-pipeline.js';
import { InterruptedImports } from './pipeline/interrupted-imports.js';
import { StatementImportReviewService } from './review/statement-import-review.service.js';
import { StatementImportsController } from './statement-imports.controller.js';
import { StatementImportsService } from './statement-imports.service.js';
import { UpcomingInstallmentsController } from './upcoming-installments.controller.js';
import { UpcomingInstallmentsService } from './upcoming-installments.service.js';

/**
 * `STATEMENT_EXTRACTOR=fake` swaps Claude for the fixture-backed fake, for
 * local UI work without spending API calls. e2e tests override the provider.
 */
function statementExtractorFromEnv(): StatementExtractor {
  if (process.env.STATEMENT_EXTRACTOR === 'fake') {
    return new FakeStatementExtractor(undefined, Number(process.env.FAKE_EXTRACTOR_DELAY_MS ?? 0));
  }
  return new ClaudeStatementExtractor();
}

@Module({
  imports: [PrismaModule, AuthModule, ExpenseCategoriesModule],
  controllers: [StatementImportsController, UpcomingInstallmentsController],
  providers: [
    StatementImportsService,
    StatementImportReviewService,
    UpcomingInstallmentsService,
    StatementImportPipeline,
    LockedPdfs,
    StatementImportQuota,
    InterruptedImports,
    { provide: STATEMENT_EXTRACTOR, useFactory: statementExtractorFromEnv },
  ],
})
export class StatementImportsModule {}
