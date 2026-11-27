import * as mupdf from 'mupdf';

/**
 * A PDF ready for the Statement Extractor, or why it isn't: it needs a
 * password the User hasn't given, or the one given doesn't open it.
 */
export type OpenedPdf =
  | { status: 'OPEN'; data: Buffer }
  | { status: 'NEEDS_PASSWORD' }
  | { status: 'WRONG_PASSWORD' };

/**
 * Opens an uploaded PDF in memory and hands back unencrypted bytes (ADR 0008).
 *
 * Most bank PDFs are encrypted only to restrict permissions and open with
 * the empty password, so that is always tried first; only when it fails is
 * the User asked for one. Without a `password` the answer is then
 * NEEDS_PASSWORD; with one that doesn't open the file, WRONG_PASSWORD.
 *
 * The password is never stored or logged here. A file mupdf can't parse is
 * returned as it came: whether it's a Statement is the extractor's call.
 */
export function openPdf(pdf: Buffer, password?: string): OpenedPdf {
  let document: mupdf.PDFDocument;
  try {
    document = new mupdf.PDFDocument(pdf);
  } catch {
    return { status: 'OPEN', data: pdf };
  }

  try {
    if (!document.getTrailer().get('Encrypt').isDictionary()) return { status: 'OPEN', data: pdf };

    if (document.needsPassword() && document.authenticatePassword('') === 0) {
      if (password === undefined || password === '') return { status: 'NEEDS_PASSWORD' };
      if (document.authenticatePassword(password) === 0) return { status: 'WRONG_PASSWORD' };
    }

    return { status: 'OPEN', data: Buffer.from(document.saveToBuffer('encrypt=none').asUint8Array()) };
  } finally {
    document.destroy();
  }
}
