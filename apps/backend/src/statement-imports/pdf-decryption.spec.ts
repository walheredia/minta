import { describe, expect, it } from 'vitest';
import { encryptPdf, onePagePdf } from './extractor/fixtures/encrypted-fixture-pdf.js';
import { openPdf } from './pdf-decryption.js';
import { runQpdf } from './qpdf.js';

/** Asserts `pdf` is a plain, unencrypted PDF whose page draws `text`. */
async function expectPlainPdfReading(pdf: Buffer, text: string): Promise<void> {
  expect((await runQpdf(['--is-encrypted', '/in.pdf'], { '/in.pdf': pdf })).exitCode).toBe(2);
  expect((await runQpdf(['--check', '/in.pdf'], { '/in.pdf': pdf })).exitCode).toBe(0);
  expect(pdf.includes('/Encrypt')).toBe(false);
  expect(pdf.toString('latin1')).toContain(`(${text}) Tj`);
}

describe('openPdf', () => {
  it('hands back an unencrypted PDF as it came', async () => {
    const pdf = onePagePdf('Resumen sin clave');

    expect(await openPdf(pdf)).toEqual({ status: 'OPEN', data: pdf });
  });

  it('opens a permissions-only encrypted PDF without asking for a password, decrypted', async () => {
    const pdf = await encryptPdf(onePagePdf('Resumen con permisos'), { ownerPassword: 'banco', cipher: 'rc4-128' });

    const opened = await openPdf(pdf);

    expect(opened.status).toBe('OPEN');
    if (opened.status !== 'OPEN') return;
    await expectPlainPdfReading(opened.data, 'Resumen con permisos');
  });

  it('asks for the password when the empty one does not open the PDF', async () => {
    const pdf = await encryptPdf(onePagePdf('Resumen protegido'), { userPassword: 'secreto', ownerPassword: 'banco' });

    expect(await openPdf(pdf)).toEqual({ status: 'NEEDS_PASSWORD' });
  });

  it('rejects a wrong password', async () => {
    const pdf = await encryptPdf(onePagePdf('Resumen protegido'), { userPassword: 'secreto', ownerPassword: 'banco' });

    expect(await openPdf(pdf, 'otra')).toEqual({ status: 'WRONG_PASSWORD' });
  });

  it('decrypts with the right password', async () => {
    const pdf = await encryptPdf(onePagePdf('Resumen protegido'), {
      userPassword: 'secreto',
      ownerPassword: 'banco',
      cipher: 'aes-128',
    });

    const opened = await openPdf(pdf, 'secreto');

    expect(opened.status).toBe('OPEN');
    if (opened.status !== 'OPEN') return;
    await expectPlainPdfReading(opened.data, 'Resumen protegido');
  });

  it('leaves a file it cannot parse to the extractor', async () => {
    const broken = Buffer.from('%PDF-1.7\nnot really a pdf');

    expect(await openPdf(broken)).toEqual({ status: 'OPEN', data: broken });
  });

  it('leaves the process exit code alone', async () => {
    const pdf = await encryptPdf(onePagePdf('Resumen protegido'), { userPassword: 'secreto', ownerPassword: 'banco' });
    const exitCode = process.exitCode;

    await openPdf(pdf, 'otra');

    expect(process.exitCode).toBe(exitCode);
  });
});
