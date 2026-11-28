import { Inject, Injectable, Logger, type OnApplicationShutdown } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service.js';
import {
  STATEMENT_EXTRACTOR,
  type StatementExtractor,
  type StatementSource,
} from '../extractor/statement-extractor.js';
import { upsertCards } from './cards-step.js';
import { refuseDuplicateStatement } from './duplicate-statement-step.js';
import { flagPossibleDuplicates } from './duplicates-step.js';
import { extractStatement } from './extract-step.js';
import { finishImport } from './finish-step.js';
import type { ImportContext } from './import-context.js';
import { FAILURE_REASONS, ImportFailure } from './import-failure.js';
import { reconcileInstallments } from './installments-step.js';
import { recordLines } from './lines-step.js';

/**
 * The Statement Import pipeline (spec, "Import pipeline"), run in the
 * background inside the backend process (ADR 0001). Each numbered step is
 * its own function in this folder, so later work extends one step:
 *
 * 1–4. Quota, grouping, duplicate file, password: at upload time, before an
 *      import starts (statement-imports.service.ts; tickets 03, 08, 09; the
 *      quota lives in ../import-quota.ts).
 * On startup, imports a restart cut short become FAILED: interrupted-imports.ts.
 * 5.   Extraction ............................ extract-step.ts
 * 6.   Duplicate Statement ................... duplicate-statement-step.ts (after 7: it needs the Card Account)
 * 7.   Cards and Cardholders ................. cards-step.ts
 * 8.   Lines into Expenses ................... lines-step.ts (rules/review: ticket 04)
 *      Installment reconciliation ............ installments-step.ts
 * 9.   Missing installments .................. installments-step.ts
 * 10.  Future installments ................... installments-step.ts
 * 11.  Possible duplicates ................... duplicates-step.ts
 *      Totals check .......................... ../totals-check.ts (computed on read)
 * 12.  Finish ................................ finish-step.ts
 *
 * Extraction runs outside any transaction (it can take minutes); everything
 * written for one import happens in a single transaction after it.
 */
@Injectable()
export class StatementImportPipeline implements OnApplicationShutdown {
  private readonly logger = new Logger(StatementImportPipeline.name);
  private readonly running = new Set<Promise<void>>();

  constructor(
    private readonly prisma: PrismaService,
    @Inject(STATEMENT_EXTRACTOR) private readonly extractor: StatementExtractor,
  ) {}

  /** Starts processing an import without waiting for it. */
  start(context: ImportContext, source: StatementSource): void {
    const job = this.run(context, source).finally(() => this.running.delete(job));
    this.running.add(job);
  }

  /** Lets in-flight imports finish their write before the app closes. */
  async onApplicationShutdown(): Promise<void> {
    await Promise.allSettled(this.running);
  }

  async run(context: ImportContext, source: StatementSource): Promise<void> {
    try {
      const extracted = await extractStatement(this.prisma, this.extractor, context, source);

      await this.prisma.$transaction(
        async (tx) => {
          const cards = await upsertCards(tx, context, extracted.extraction);
          await refuseDuplicateStatement(tx, context, extracted.extraction, cards.cardAccountId);
          const lineTotals = await recordLines(tx, context, extracted, cards);
          await reconcileInstallments(tx, context, extracted.extraction, cards);
          await flagPossibleDuplicates(tx, context);
          await finishImport(tx, context, extracted.extraction, cards, lineTotals);
        },
        { timeout: 30_000 },
      );
    } catch (error) {
      if (!(error instanceof ImportFailure)) {
        this.logger.error(`Statement Import ${context.importId} failed`, error instanceof Error ? error.stack : error);
      }
      const failure =
        error instanceof ImportFailure ? error : new ImportFailure(FAILURE_REASONS.unreadable, false);
      await this.fail(context, failure).catch((failError: unknown) => {
        this.logger.error(`Could not mark Statement Import ${context.importId} as failed`, failError);
      });
    }
  }

  private async fail(context: ImportContext, failure: ImportFailure): Promise<void> {
    await this.prisma.statementImport.update({
      where: { id: context.importId },
      data: {
        status: 'FAILED',
        failureReason: failure.reason,
        failureCountsAgainstQuota: failure.countsAgainstQuota,
        finishedAt: new Date(),
      },
    });
  }
}
