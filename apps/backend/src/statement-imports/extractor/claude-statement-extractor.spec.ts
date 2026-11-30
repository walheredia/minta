import { buildExtractionRequest } from './claude-statement-extractor.js';
import type { CatalogCategory } from './statement-extractor.js';

const catalog: CatalogCategory[] = [
  {
    id: 'sys-super',
    name: 'Supermercado',
    source: 'SYSTEM',
    group: 'Alimentación',
  },
  { id: 'sys-otros', name: 'Otros', source: 'SYSTEM', group: 'Otros' },
  { id: 'hh-club', name: 'Club de Juan', source: 'HOUSEHOLD', group: null },
];

const pdfBytes = Buffer.from('%PDF-1.7 fake statement');

describe('buildExtractionRequest', () => {
  it('sends a PDF Statement as a base64 document block before the instruction', () => {
    const request = buildExtractionRequest({
      source: { kind: 'PDF', data: pdfBytes },
      catalog,
    });

    expect(request.messages).toHaveLength(1);
    const [message] = request.messages;
    expect(message.role).toBe('user');
    const content = message.content as unknown as Array<
      Record<string, unknown>
    >;
    expect(content[0]).toEqual({
      type: 'document',
      source: {
        type: 'base64',
        media_type: 'application/pdf',
        data: pdfBytes.toString('base64'),
      },
    });
    expect(content.at(-1)).toMatchObject({ type: 'text' });
  });

  it('sends screenshots as image blocks in upload order', () => {
    const first = Buffer.from('first');
    const second = Buffer.from('second');
    const request = buildExtractionRequest({
      source: {
        kind: 'IMAGES',
        images: [
          { data: first, mediaType: 'image/png' },
          { data: second, mediaType: 'image/jpeg' },
        ],
      },
      catalog,
    });

    const content = request.messages[0].content as unknown as Array<
      Record<string, unknown>
    >;
    expect(content.slice(0, 2)).toEqual([
      {
        type: 'image',
        source: {
          type: 'base64',
          media_type: 'image/png',
          data: first.toString('base64'),
        },
      },
      {
        type: 'image',
        source: {
          type: 'base64',
          media_type: 'image/jpeg',
          data: second.toString('base64'),
        },
      },
    ]);
  });

  it('uses Claude Opus 5.5 with streaming-sized output, explicit effort and refusal fallbacks', () => {
    const request = buildExtractionRequest({
      source: { kind: 'PDF', data: pdfBytes },
      catalog,
    });

    expect(request.model).toBe('claude-opus-5-5');
    expect(request.max_tokens).toBeGreaterThanOrEqual(32000);
    expect(request.output_config?.effort).toBe('high');
    expect(request.fallbacks).toBe('default');
    expect(request.betas).toContain('server-side-fallback-2026-07-01');
  });

  it('constrains the output to the extraction JSON Schema', () => {
    const request = buildExtractionRequest({
      source: { kind: 'PDF', data: pdfBytes },
      catalog,
    });

    const format = request.output_config?.format;
    expect(format?.type).toBe('json_schema');
    const schema = format!.schema as {
      type: string;
      properties: Record<string, unknown>;
      required: string[];
    };
    expect(schema.type).toBe('object');
    expect(schema.required).toEqual(
      expect.arrayContaining(['isStatement', 'mixedScreenshots', 'cards', 'lines']),
    );
    // Nullable fields go out as optional ones (see statementExtractionJsonSchema).
    expect(Object.keys(schema.properties)).toEqual(
      expect.arrayContaining(['statement', 'upcomingInstallmentTotals']),
    );
    expect(schema.required).not.toContain('statement');
  });

  it('puts the System Category catalog in a cached system prefix and the Household categories after it', () => {
    const request = buildExtractionRequest({
      source: { kind: 'PDF', data: pdfBytes },
      catalog,
    });

    const system = request.system as Array<{
      type: string;
      text: string;
      cache_control?: unknown;
    }>;
    const cachedIndex = system.findIndex((block) => block.cache_control);
    expect(system[cachedIndex].cache_control).toEqual({ type: 'ephemeral' });
    const cachedPrefix = system
      .slice(0, cachedIndex + 1)
      .map((block) => block.text)
      .join('\n');
    expect(cachedPrefix).toContain('sys-super');
    expect(cachedPrefix).toContain('Supermercado');
    expect(cachedPrefix).not.toContain('hh-club');

    const afterPrefix = system
      .slice(cachedIndex + 1)
      .map((block) => block.text)
      .join('\n');
    expect(afterPrefix).toContain('hh-club');
    expect(afterPrefix).toContain('Club de Juan');
  });

  it('keeps the cached prefix byte-identical across Households', () => {
    const other: CatalogCategory[] = [
      ...catalog.filter((category) => category.source === 'SYSTEM'),
      { id: 'hh-other', name: 'Jardinero', source: 'HOUSEHOLD', group: null },
    ];
    const a = buildExtractionRequest({
      source: { kind: 'PDF', data: pdfBytes },
      catalog,
    });
    const b = buildExtractionRequest({
      source: { kind: 'PDF', data: Buffer.from('other') },
      catalog: other,
    });

    expect(a.system![0]).toEqual(b.system![0]);
  });
});
