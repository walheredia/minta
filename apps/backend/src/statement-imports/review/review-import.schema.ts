import { z } from 'zod';
import { categoryRefSchema } from '../../expense-categories/category-ref.schema.js';

const reviewGroupSchema = z.object({
  /** The group's Merchant key; null for the lines with no identified Merchant. */
  merchantKey: z.string().min(1).max(120).nullable(),
  category: categoryRefSchema,
  /** Create or update the Household's Merchant Rule with `category`. */
  remember: z.boolean(),
  overrides: z
    .array(z.object({ expenseId: z.string().min(1), category: categoryRefSchema }))
    .default([]),
});

/**
 * `POST /api/statement-imports/:id/review`. Ticket 07 adds `duplicates`
 * (`[{ importedExpenseId, manualExpenseId, keep }]`) beside `groups`.
 */
export const reviewImportSchema = z.object({
  groups: z.array(reviewGroupSchema).max(500).default([]),
});

export type ReviewImportDto = z.infer<typeof reviewImportSchema>;
