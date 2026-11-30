import { z } from 'zod';

/** `GET /api/expenses/summary?month=YYYY-MM`; the month defaults to the current one (UTC). */
export const expenseSummaryQuerySchema = z.object({
  month: z
    .string()
    .regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'El mes tiene que tener la forma AAAA-MM.')
    .optional(),
});

export type ExpenseSummaryQuery = z.infer<typeof expenseSummaryQuerySchema>;
