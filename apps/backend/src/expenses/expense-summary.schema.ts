import { z } from 'zod';

/** A calendar month: `month` is 1..12. */
export interface CalendarMonth {
  year: number;
  month: number;
}

/** The current calendar month in UTC, as Expense dates are stored at UTC midnight. */
export function currentCalendarMonth(now: Date = new Date()): CalendarMonth {
  return { year: now.getUTCFullYear(), month: now.getUTCMonth() + 1 };
}

/** `YYYY-MM`, as the API takes and returns it. */
export function formatCalendarMonth({ year, month }: CalendarMonth): string {
  return `${year}-${String(month).padStart(2, '0')}`;
}

/** `GET /api/expenses/summary?month=YYYY-MM`; the month defaults to the current one (UTC). */
export const expenseSummaryQuerySchema = z.object({
  month: z
    .string()
    .regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'El mes tiene que tener la forma AAAA-MM.')
    .transform((raw): CalendarMonth => {
      const [year, month] = raw.split('-').map(Number);
      return { year, month };
    })
    .optional(),
});

export type ExpenseSummaryQuery = z.infer<typeof expenseSummaryQuerySchema>;
