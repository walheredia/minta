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

const duplicateDecisionSchema = z.object({
  importedExpenseId: z.string().min(1),
  manualExpenseId: z.string().min(1),
  /** IMPORTED deletes the hand-entered Expense; BOTH keeps the two. */
  keep: z.enum(['IMPORTED', 'BOTH']),
});

/** `POST /api/statement-imports/:id/review`. */
export const reviewImportSchema = z.object({
  groups: z.array(reviewGroupSchema).max(500).default([]),
  duplicates: z.array(duplicateDecisionSchema).max(500).default([]),
});

export type ReviewImportDto = z.infer<typeof reviewImportSchema>;
