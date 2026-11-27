import * as mupdf from 'mupdf';
import { fixtureMarker } from './fixture-pdf.js';

export interface PdfEncryption {
  /** Needed to open the file; omit for permissions-only encryption. */
  userPassword?: string;
  ownerPassword: string;
}

/**
 * A real, encrypted one-page PDF that names a fixture inside its (encrypted)
 * page content, so the `FakeStatementExtractor` recognizes it only once it
 * was decrypted. For tests and local UI work on password-protected PDFs.
 */
export function encryptedFixturePdf(fixtureName: string, encryption: PdfEncryption): Buffer {
  const document = new mupdf.PDFDocument();
  try {
    const font = document.addSimpleFont(new mupdf.Font('Helvetica'));
    const resources = document.addObject({ Font: { F1: font } });
    const content = `BT /F1 12 Tf 72 720 Td (${fixtureMarker(fixtureName)}) Tj ET`;
    document.insertPage(-1, document.addPage([0, 0, 595, 842], 0, resources, content));

    const options = [
      'encrypt=aes-256',
      `owner-password=${encryption.ownerPassword}`,
      ...(encryption.userPassword ? [`user-password=${encryption.userPassword}`] : []),
    ].join(',');
    return Buffer.from(document.saveToBuffer(options).asUint8Array());
  } finally {
    document.destroy();
  }
}
