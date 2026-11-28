import * as mupdf from 'mupdf';
import { describe, expect, it } from 'vitest';
import { openPdf } from './pdf-decryption.js';

/** A one-page PDF reading `text`, optionally encrypted with mupdf's writer options. */
function generatePdf(text: string, encryption?: string): Buffer {
  const document = new mupdf.PDFDocument();
  const font = document.addSimpleFont(new mupdf.Font('Helvetica'));
  const resources = document.addObject({ Font: { F1: font } });
  const page = document.addPage([0, 0, 595, 842], 0, resources, `BT /F1 12 Tf 72 720 Td (${text}) Tj ET`);
  document.insertPage(-1, page);
  const options = encryption ?? '';
  return Buffer.from(document.saveToBuffer(options).asUint8Array());
}

function textOf(pdf: Buffer): string {
  const document = mupdf.Document.openDocument(pdf, 'application/pdf');
  expect(document.needsPassword()).toBe(false);
  return document.loadPage(0).toStructuredText('').asText().trim();
}

describe('openPdf', () => {
  it('hands back an unencrypted PDF as it came', () => {
    const pdf = generatePdf('Resumen sin clave');

    const opened = openPdf(pdf);

    expect(opened).toEqual({ status: 'OPEN', data: pdf });
  });

  it('opens a permissions-only encrypted PDF without asking for a password, decrypted', () => {
    const pdf = generatePdf('Resumen con permisos', 'encrypt=rc4-128,owner-password=banco');

    const opened = openPdf(pdf);

    expect(opened.status).toBe('OPEN');
    if (opened.status !== 'OPEN') return;
    expect(opened.data.includes('/Encrypt')).toBe(false);
    expect(textOf(opened.data)).toBe('Resumen con permisos');
  });

  it('asks for the password when the empty one does not open the PDF', () => {
    const pdf = generatePdf('Resumen protegido', 'encrypt=aes-256,user-password=secreto,owner-password=banco');

    expect(openPdf(pdf)).toEqual({ status: 'NEEDS_PASSWORD' });
  });

  it('rejects a wrong password', () => {
    const pdf = generatePdf('Resumen protegido', 'encrypt=aes-256,user-password=secreto,owner-password=banco');

    expect(openPdf(pdf, 'otra')).toEqual({ status: 'WRONG_PASSWORD' });
  });

  it('decrypts with the right password', () => {
    const pdf = generatePdf('Resumen protegido', 'encrypt=aes-128,user-password=secreto,owner-password=banco');

    const opened = openPdf(pdf, 'secreto');

    expect(opened.status).toBe('OPEN');
    if (opened.status !== 'OPEN') return;
    expect(opened.data.includes('/Encrypt')).toBe(false);
    expect(textOf(opened.data)).toBe('Resumen protegido');
  });

  it('leaves a file it cannot parse to the extractor', () => {
    const broken = Buffer.from('%PDF-1.7\nnot really a pdf');

    expect(openPdf(broken)).toEqual({ status: 'OPEN', data: broken });
  });
});
