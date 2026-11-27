import { normalizeCategoryKey } from '../expense-categories/category-name.js';

/**
 * Cardholders are matched by name within the Household, exactly after
 * removing case, accents and spacing differences ("MARÍA  LÓPEZ" = "Maria
 * Lopez"). A misspelling creates a second Cardholder (spec, Further Notes).
 */
export function normalizeCardholderName(raw: string): string {
  return normalizeCategoryKey(raw);
}

/** Statements print names in capitals; show them as "Ana Perez". */
export function displayCardholderName(raw: string): string {
  return raw
    .trim()
    .replace(/\s+/g, ' ')
    .toLocaleLowerCase('es-AR')
    .replace(/(^|[\s'-])(\p{L})/gu, (_match, separator: string, letter: string) =>
      separator + letter.toLocaleUpperCase('es-AR'),
    );
}
