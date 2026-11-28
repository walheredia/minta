import { z } from 'zod';

/** A blank alias clears it: the screen falls back to the issuer. */
export const updateCardAccountSchema = z.object({
  alias: z
    .string()
    .trim()
    .max(80, 'El nombre puede tener hasta 80 caracteres.')
    .transform((alias) => (alias === '' ? null : alias))
    .nullable(),
});

export type UpdateCardAccountDto = z.infer<typeof updateCardAccountSchema>;

export const updateCardholderSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, 'Escribí un nombre.')
    .max(120, 'El nombre puede tener hasta 120 caracteres.')
    .optional(),
  /** A User of the same Household; null unlinks. */
  userId: z.string().min(1).nullable().optional(),
});

export type UpdateCardholderDto = z.infer<typeof updateCardholderSchema>;
