import { HttpException, HttpStatus, Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';

/** Imports a Household can start per calendar month (spec, "Limits"). */
export const QUOTA_LIMITS = { pdf: 10, images: 50 } as const;

/**
 * Households live in Argentina, so the month turns at midnight there.
 * Argentina is UTC-3 all year (no daylight saving time).
 */
const ARGENTINA_OFFSET_MS = -3 * 60 * 60 * 1000;

export interface QuotaUsage {
  pdf: { used: number; limit: number };
  images: { used: number; limit: number };
  /** First day of next month, "YYYY-MM-DD", when the quota renews. */
  resetsOn: string;
}

/** What an upload would spend: one per PDF, one per image. */
export interface QuotaRequest {
  pdf: number;
  images: number;
}

/** The current calendar month in Argentina: its first instant and the day it renews. */
export function quotaMonth(now: Date): { start: Date; resetsOn: string } {
  const local = new Date(now.getTime() + ARGENTINA_OFFSET_MS);
  const year = local.getUTCFullYear();
  const month = local.getUTCMonth();
  const start = new Date(Date.UTC(year, month, 1) - ARGENTINA_OFFSET_MS);
  const next = new Date(Date.UTC(year, month + 1, 1));
  return { start, resetsOn: next.toISOString().slice(0, 10) };
}

/** "1/12" from "2026-12-01", like the rest of the UI's short dates. */
function dayAndMonth(isoDate: string): string {
  const [, month, day] = isoDate.split('-');
  return `${Number(day)}/${month}`;
}

function remainingMessage(remaining: number, kind: 'pdf' | 'images'): string {
  if (kind === 'pdf') {
    return remaining === 1
      ? 'Este mes te queda 1 importación de PDF: elegí un solo resumen.'
      : `Este mes te quedan ${remaining} importaciones de PDF: elegí hasta ${remaining} resúmenes.`;
  }
  return remaining === 1
    ? 'Este mes te queda 1 captura para importar: elegí una sola.'
    : `Este mes te quedan ${remaining} capturas para importar: elegí hasta ${remaining}.`;
}

/**
 * The Household's monthly import quota (pipeline step 1). Every import
 * started this month counts, undone ones included, except those that FAILED
 * on Minta's or the API's side (`failureCountsAgainstQuota` false). PDFs
 * count one per import; image imports count one per image.
 *
 * The check runs before the imports are created, without a lock: two uploads
 * racing at the very edge of the limit can both pass. That is acceptable for
 * a monthly fair-use limit.
 */
@Injectable()
export class StatementImportQuota {
  constructor(private readonly prisma: PrismaService) {}

  async usage(householdId: string, now = new Date()): Promise<QuotaUsage> {
    const { start, resetsOn } = quotaMonth(now);
    const counted = {
      householdId,
      createdAt: { gte: start },
      NOT: { status: 'FAILED' as const, failureCountsAgainstQuota: false },
    };
    const [pdf, images] = await Promise.all([
      this.prisma.statementImport.count({ where: { ...counted, kind: 'PDF' } }),
      this.prisma.statementImport.aggregate({
        where: { ...counted, kind: 'IMAGES' },
        _sum: { imageCount: true },
      }),
    ]);
    return {
      pdf: { used: pdf, limit: QUOTA_LIMITS.pdf },
      images: { used: images._sum.imageCount ?? 0, limit: QUOTA_LIMITS.images },
      resetsOn,
    };
  }

  /** Throws 429, with the usage and reset date, when the upload doesn't fit. */
  async assertAvailable(householdId: string, request: QuotaRequest): Promise<void> {
    const quota = await this.usage(householdId);
    const over = (['pdf', 'images'] as const).find(
      (kind) => request[kind] > 0 && quota[kind].used + request[kind] > quota[kind].limit,
    );
    if (!over) return;

    const remaining = Math.max(0, quota[over].limit - quota[over].used);
    const message =
      remaining === 0
        ? `Llegaste al límite de este mes. Se renueva el ${dayAndMonth(quota.resetsOn)}.`
        : remainingMessage(remaining, over);
    throw new HttpException(
      { statusCode: HttpStatus.TOO_MANY_REQUESTS, message, quota },
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }
}
