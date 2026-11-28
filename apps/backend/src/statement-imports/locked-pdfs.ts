import { Injectable, type OnApplicationShutdown } from '@nestjs/common';
import type { ImportContext } from './pipeline/import-context.js';

/** How long an import waits for its PDF's password before giving up. */
export const PASSWORD_WAIT_MS = 2 * 60 * 60 * 1000;

interface LockedPdf {
  context: ImportContext;
  pdf: Buffer;
  timer: NodeJS.Timeout;
}

/**
 * The encrypted PDFs of imports waiting in NEEDS_PASSWORD, held in memory
 * only: the original file is never stored (ADR 0008). An entry is dropped
 * once its password opens it, after {@link PASSWORD_WAIT_MS}, or when the
 * app stops; an import whose PDF is gone has to be uploaded again.
 */
@Injectable()
export class LockedPdfs implements OnApplicationShutdown {
  private readonly locked = new Map<string, LockedPdf>();

  /** Holds `pdf` until {@link take}; calls `onExpired` if nobody takes it in time. */
  hold(context: ImportContext, pdf: Buffer, onExpired: () => void): void {
    const timer = setTimeout(() => {
      this.locked.delete(context.importId);
      onExpired();
    }, PASSWORD_WAIT_MS);
    timer.unref();
    this.locked.set(context.importId, { context, pdf, timer });
  }

  /** The held PDF of an import, if it is still here. */
  peek(importId: string): { context: ImportContext; pdf: Buffer } | undefined {
    return this.locked.get(importId);
  }

  /** Lets go of an import's PDF. */
  release(importId: string): void {
    const entry = this.locked.get(importId);
    if (!entry) return;
    clearTimeout(entry.timer);
    this.locked.delete(importId);
  }

  onApplicationShutdown(): void {
    for (const importId of this.locked.keys()) this.release(importId);
  }
}
