import { Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service.js';
import { FAILURE_REASONS, ImportFailure, failImports } from './import-failure.js';

/**
 * Imports run inside the backend process (ADR 0001) and their files live only
 * in memory (ADR 0008), so an import still PROCESSING when the backend starts
 * was cut short by a restart and can never finish. The same goes for one
 * waiting in NEEDS_PASSWORD: its encrypted PDF was only held in memory. At startup they become
 * FAILED without spending quota; the User retries by uploading the file again.
 */
@Injectable()
export class InterruptedImports implements OnApplicationBootstrap {
  private readonly logger = new Logger(InterruptedImports.name);

  constructor(private readonly prisma: PrismaService) {}

  async onApplicationBootstrap(): Promise<void> {
    const count = await failImports(this.prisma, new ImportFailure(FAILURE_REASONS.interrupted, false), {
      from: ['PROCESSING', 'NEEDS_PASSWORD'],
    });
    if (count > 0) this.logger.warn(`Marked ${count} interrupted Statement Import(s) as failed`);
  }
}
