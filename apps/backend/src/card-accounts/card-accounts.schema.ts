import { z } from 'zod';
import { todayInArgentina } from './commitment.js';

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

/** A positive amount with at most two decimals, sent as text or number; blank or null means none. */
const paymentAmount = z
  .union([z.string().trim(), z.number()])
  .nullish()
  .transform((value) => (value === '' || value === null || value === undefined ? null : String(value)))
  .refine((value) => value === null || /^\d+(\.\d{1,2})?$/.test(value), 'Escribí un monto con hasta dos decimales.')
  .refine((value) => value === null || Number(value) > 0, 'El monto debe ser mayor a 0.')
  .refine((value) => value === null || Number(value) < 1e12, 'El monto es demasiado grande.');

/** A Statement Payment (ADR 0009): pesos, saved dollars or both; full or partial is the User's call. */
export const statementPaymentSchema = z
  .object({
    amountArs: paymentAmount,
    amountUsd: paymentAmount,
    kind: z.enum(['FULL', 'PARTIAL'], 'Elegí si fue un pago total o parcial.'),
    paidOn: z.iso.date('Elegí la fecha del pago.').refine(
      (paidOn) => paidOn <= todayInArgentina(),
      'La fecha del pago no puede ser futura.',
    ),
  })
  .refine((payment) => payment.amountArs !== null || payment.amountUsd !== null, {
    message: 'Escribí cuánto pagaste en pesos, en dólares o en los dos.',
    path: ['amountArs'],
  });

export type StatementPaymentDto = z.infer<typeof statementPaymentSchema>;
