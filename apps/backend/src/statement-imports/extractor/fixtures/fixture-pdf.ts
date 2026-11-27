/**
 * Builds the bytes of a fake "PDF" that names a fixture. The
 * `FakeStatementExtractor` reads the name back and returns that fixture's
 * hand-written extraction. A `nonce` changes the bytes (and so the file hash)
 * without changing the extraction, to upload "another file" of the same
 * Statement.
 */
export function fixturePdf(fixtureName: string, nonce = ''): Buffer {
  return Buffer.from(`%PDF-1.4\n${fixtureMarker(fixtureName)}\n%nonce:${nonce}\n%%EOF\n`, 'latin1');
}

/** The text that names a fixture inside a file. */
export function fixtureMarker(fixtureName: string): string {
  return `%minta-fixture:${fixtureName}`;
}

const FIXTURE_MARKER = /%minta-fixture:([a-z0-9-]+)/;

/**
 * The fixture a fake PDF names, or null for any other file. The whole file
 * is searched: in a real PDF (see `encryptedFixturePdf`) the name sits in the
 * page content, past the header.
 */
export function fixtureNameOf(bytes: Buffer): string | null {
  return FIXTURE_MARKER.exec(bytes.toString('latin1'))?.[1] ?? null;
}
