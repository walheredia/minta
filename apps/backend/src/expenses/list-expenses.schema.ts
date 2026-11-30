import { z } from 'zod';

export const DEFAULT_PAGE_SIZE = 25;
export const MAX_PAGE_SIZE = 100;

/** Where a page of the history ends: its last Expense's date and id. */
export interface ExpenseCursor {
  occurredAt: Date;
  id: string;
}

const cursorPayloadSchema = z.object({ o: z.iso.datetime(), i: z.string().min(1) });

/** The opaque `nextCursor` the client sends back as `cursor`. */
export function encodeCursor({ occurredAt, id }: ExpenseCursor): string {
  return Buffer.from(JSON.stringify({ o: occurredAt.toISOString(), i: id })).toString('base64url');
}

function decodeCursor(raw: string): ExpenseCursor | null {
  try {
    const parsed = cursorPayloadSchema.safeParse(JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')));
    return parsed.success ? { occurredAt: new Date(parsed.data.o), id: parsed.data.i } : null;
  } catch {
    return null;
  }
}

/**
 * `GET /api/expenses?limit&cursor&pendingReview`. `limit` is clamped to
 * 1..100 (25 when absent); a cursor this API didn't issue is a 400.
 */
export const listExpensesQuerySchema = z.object({
  limit: z.coerce
    .number('El límite tiene que ser un número.')
    .int('El límite tiene que ser un número entero.')
    .optional()
    .transform((limit) => Math.min(MAX_PAGE_SIZE, Math.max(1, limit ?? DEFAULT_PAGE_SIZE))),
  cursor: z
    .string()
    .optional()
    .transform((raw, context) => {
      if (raw === undefined) return undefined;
      const cursor = decodeCursor(raw);
      if (!cursor) {
        context.addIssue({ code: 'custom', message: 'El cursor no es válido.' });
        return z.NEVER;
      }
      return cursor;
    }),
  pendingReview: z
    .string()
    .optional()
    .transform((value) => value === 'true'),
});

export type ListExpensesQuery = z.infer<typeof listExpensesQuerySchema>;
