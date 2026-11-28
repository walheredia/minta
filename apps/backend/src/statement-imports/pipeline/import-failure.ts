/**
 * Why an import ended FAILED, in the words the User reads on its status card,
 * and whether that failure spends the Household's monthly quota (failures on
 * Minta's or the API's side, and files that aren't Statements, don't).
 */
export class ImportFailure extends Error {
  constructor(
    readonly reason: string,
    readonly countsAgainstQuota: boolean,
  ) {
    super(reason);
    this.name = 'ImportFailure';
  }
}

export const FAILURE_REASONS = {
  notAStatement:
    'Este archivo no parece un resumen de tarjeta. Subí el PDF del resumen que te manda el banco.',
  mixedScreenshots: 'Estas capturas son de resúmenes distintos: importalas por separado.',
  unreadable: 'No pudimos leer el resumen. Probá otra vez en un rato.',
  interrupted: 'La importación se interrumpió. Volvé a subir el resumen.',
} as const;
