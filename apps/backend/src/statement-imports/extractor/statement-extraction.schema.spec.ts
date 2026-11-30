import {
  restoreOmittedNulls,
  statementExtractionJsonSchema,
  statementExtractionSchema,
} from './statement-extraction.schema.js';

// Keywords the Messages API rejects in `output_config.format` schemas
// (structured outputs): numeric and string-length constraints.
const UNSUPPORTED_KEYWORDS = [
  'minimum',
  'maximum',
  'exclusiveMinimum',
  'exclusiveMaximum',
  'multipleOf',
  'minLength',
  'maxLength',
];

function walk(
  node: unknown,
  visit: (value: Record<string, unknown>, path: string) => void,
  path = '$',
): void {
  if (Array.isArray(node)) {
    node.forEach((item, index) => walk(item, visit, `${path}[${index}]`));
    return;
  }
  if (node && typeof node === 'object') {
    const value = node as Record<string, unknown>;
    visit(value, path);
    for (const [key, child] of Object.entries(value))
      walk(child, visit, `${path}.${key}`);
  }
}

describe('statementExtractionJsonSchema', () => {
  it('contains no keyword that structured outputs rejects', () => {
    const offending: string[] = [];
    walk(statementExtractionJsonSchema(), (value, path) => {
      for (const keyword of UNSUPPORTED_KEYWORDS) {
        if (keyword in value) offending.push(`${path}.${keyword}`);
      }
    });

    expect(offending).toEqual([]);
  });

  it('closes every object with additionalProperties: false', () => {
    const open: string[] = [];
    walk(statementExtractionJsonSchema(), (value, path) => {
      if (value.type === 'object' && value.additionalProperties !== false)
        open.push(path);
    });

    expect(open).toEqual([]);
  });

  it('stays within the 16 union-typed parameters structured outputs compiles', () => {
    let unions = 0;
    walk(statementExtractionJsonSchema(), (value) => {
      if (Array.isArray(value.anyOf) || Array.isArray(value.type)) unions += 1;
    });

    expect(unions).toBeLessThanOrEqual(16);
  });
});

describe('restoreOmittedNulls', () => {
  const minimal = {
    isStatement: true,
    mixedScreenshots: false,
    statement: {
      issuer: 'Banco Ejemplo',
      closingDate: '2026-10-29',
      dueDate: '2026-11-11',
      totals: { ARS: { balanceDue: '100.00' } },
    },
    cards: [
      { label: 'Visa Gold', cardholderName: 'ANA PEREZ', additional: false },
    ],
    lines: [
      {
        date: '2026-10-13',
        rawMerchant: 'PANADERIA LUIS',
        merchantName: 'Panadería Luis',
        amount: '100.00',
        currency: 'ARS',
        kind: 'PURCHASE',
        category: { source: 'SYSTEM', id: 'cat_1' },
        confident: true,
      },
    ],
    upcomingInstallmentTotals: [],
  };

  it('turns fields Claude omitted back into nulls so the full schema accepts them', () => {
    const parsed = statementExtractionSchema.safeParse(
      restoreOmittedNulls(structuredClone(minimal)),
    );

    expect(parsed.success).toBe(true);
    expect(parsed.data?.lines[0].installmentNumber).toBeNull();
    expect(parsed.data?.cards[0].lastFour).toBeNull();
    expect(parsed.data?.statement?.accountSuffix).toBeNull();
  });

  it('keeps values Claude did send', () => {
    const withInstallment = structuredClone(minimal);
    Object.assign(withInstallment.lines[0], {
      installmentNumber: 2,
      installmentCount: 6,
    });

    const restored = restoreOmittedNulls(withInstallment) as typeof minimal & {
      lines: { installmentNumber: number; installmentCount: number }[];
    };

    expect(restored.lines[0].installmentNumber).toBe(2);
    expect(restored.lines[0].installmentCount).toBe(6);
  });
});
