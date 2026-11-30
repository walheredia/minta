import { z } from 'zod';

// The frontend mirrors this as `PAGE_SIZE` in apps/frontend/src/lib/use-expense-history.ts.
export const DEFAULT_PAGE_SIZE = 25;
export const MAX_PAGE_SIZE = 100;

/** Where a page of the history ends: its last Expense's date and id. */
export interface ExpenseCursor {
  occurredAt: Date;
  id: string;
}

/**
 * The cursor as it travels: base64url-encoded JSON. The keys are one letter
 * only to keep the token short in URLs; they never leave this file, which
 * maps them to and from {@link ExpenseCursor}.
 */
const cursorWireSchema = z
  .object({ o: z.iso.datetime(), i: z.string().min(1) })
  .transform(({ o, i }): ExpenseCursor => ({ occurredAt: new Date(o), id: i }));

type CursorWire = z.input<typeof cursorWireSchema>;

/** The opaque `nextCursor` the client sends back as `cursor`. */
export function encodeCursor({ occurredAt, id }: ExpenseCursor): string {
  const wire: CursorWire = { o: occurredAt.toISOString(), i: id };
  return Buffer.from(JSON.stringify(wire)).toString('base64url');
}

function decodeCursor(raw: string): ExpenseCursor | null {
  try {
    const parsed = cursorWireSchema.safeParse(JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')));
    return parsed.success ? parsed.data : null;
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
