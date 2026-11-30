import { runQpdf } from './qpdf.js';

/**
 * A PDF ready for the Statement Extractor, or why it isn't: it needs a
 * password the User hasn't given, or the one given doesn't open it.
 */
export type OpenedPdf =
  | { status: 'OPEN'; data: Buffer }
  | { status: 'NEEDS_PASSWORD' }
  | { status: 'WRONG_PASSWORD' };

const INPUT = '/statement.pdf';
const OUTPUT = '/decrypted.pdf';

/** qpdf exit codes: 0 success, 3 success with warnings. */
const succeeded = (exitCode: number) => exitCode === 0 || exitCode === 3;

/**
 * Opens an uploaded PDF in memory and hands back unencrypted bytes (ADR 0008).
 *
 * Most bank PDFs are encrypted only to restrict permissions and open with
 * the empty password, so that is always tried first; only when it fails is
 * the User asked for one. Without a `password` the answer is then
 * NEEDS_PASSWORD; with one that doesn't open the file, WRONG_PASSWORD.
 *
 * The password is never stored or logged here, and nothing is written to
 * disk (qpdf runs as WebAssembly on an in-memory file system). A file that
 * isn't an encrypted PDF qpdf can read is returned as it came: whether it's
 * a Statement is the extractor's call.
 */
export async function openPdf(pdf: Buffer, password?: string): Promise<OpenedPdf> {
  const withEmptyPassword = await decrypt(pdf, '');
  if (withEmptyPassword === 'UNREADABLE') return { status: 'OPEN', data: pdf };
  if (withEmptyPassword !== 'INVALID_PASSWORD') {
    const encrypted = await runQpdf(['--is-encrypted', INPUT], { [INPUT]: pdf });
    return { status: 'OPEN', data: encrypted.exitCode === 0 ? withEmptyPassword : pdf };
  }
  if (password === undefined || password === '') return { status: 'NEEDS_PASSWORD' };

  const withPassword = await decrypt(pdf, password);
  return Buffer.isBuffer(withPassword) ? { status: 'OPEN', data: withPassword } : { status: 'WRONG_PASSWORD' };
}

/**
 * The decrypted bytes (the same content when the file wasn't encrypted),
 * INVALID_PASSWORD when `password` doesn't open it, or UNREADABLE when qpdf
 * can't read it as a PDF at all.
 */
async function decrypt(pdf: Buffer, password: string): Promise<Buffer | 'INVALID_PASSWORD' | 'UNREADABLE'> {
  const run = await runQpdf(
    [`--password=${password}`, '--decrypt', '--stream-data=preserve', INPUT, OUTPUT],
    { [INPUT]: pdf },
  );
  const decrypted = succeeded(run.exitCode) ? run.output(OUTPUT) : null;
  if (decrypted) return decrypted;
  return run.errors.includes('invalid password') ? 'INVALID_PASSWORD' : 'UNREADABLE';
}
