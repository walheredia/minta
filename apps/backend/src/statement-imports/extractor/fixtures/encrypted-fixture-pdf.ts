import { runQpdf } from '../../qpdf.js';
import { fixtureMarker } from './fixture-pdf.js';

export interface PdfEncryption {
  /** Needed to open the file; omit for permissions-only encryption. */
  userPassword?: string;
  ownerPassword: string;
  /** Defaults to AES-256; banks still ship RC4 and AES-128 files. */
  cipher?: 'aes-256' | 'aes-128' | 'rc4-128';
}

/**
 * A minimal, valid one-page PDF whose page content draws `text`, with its
 * content stream left uncompressed so the text can be found in the bytes.
 */
export function onePagePdf(text: string): Buffer {
  const content = `BT /F1 12 Tf 72 720 Td (${text}) Tj ET`;
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let body = '%PDF-1.7\n';
  const offsets: number[] = [];
  objects.forEach((object, index) => {
    offsets.push(body.length);
    body += `${index + 1} 0 obj\n${object}\nendobj\n`;
  });
  const xref = body.length;
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  body += offsets.map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`).join('');
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(body, 'latin1');
}

/** Encrypts `pdf` with qpdf, keeping stream data as it was (only encrypted). */
export async function encryptPdf(pdf: Buffer, encryption: PdfEncryption): Promise<Buffer> {
  const cipher = encryption.cipher ?? 'aes-256';
  const cipherArgs = {
    'aes-256': ['--bits=256'],
    'aes-128': ['--bits=128', '--use-aes=y'],
    'rc4-128': ['--bits=128', '--use-aes=n'],
  }[cipher];
  const run = await runQpdf(
    [
      '--stream-data=preserve',
      ...(cipher === 'aes-256' ? [] : ['--allow-weak-crypto']),
      '/in.pdf',
      '--encrypt',
      `--user-password=${encryption.userPassword ?? ''}`,
      `--owner-password=${encryption.ownerPassword}`,
      ...cipherArgs,
      '--',
      '/out.pdf',
    ],
    { '/in.pdf': pdf },
  );
  const encrypted = run.output('/out.pdf');
  if (run.exitCode !== 0 || !encrypted) throw new Error(`qpdf could not encrypt the PDF (exit ${run.exitCode})`);
  return encrypted;
}

/**
 * A real, encrypted one-page PDF that names a fixture inside its (encrypted)
 * page content, so the `FakeStatementExtractor` recognizes it only once it
 * was decrypted. For tests and local UI work on password-protected PDFs.
 */
export function encryptedFixturePdf(fixtureName: string, encryption: PdfEncryption): Promise<Buffer> {
  return encryptPdf(onePagePdf(fixtureMarker(fixtureName)), encryption);
}
