/**
 * Builds the bytes of a fake "PDF" that names a fixture. The
 * `FakeStatementExtractor` reads the name back and returns that fixture's
 * hand-written extraction. A `nonce` changes the bytes (and so the file hash)
 * without changing the extraction, to upload "another file" of the same
 * Statement.
 */
export function fixturePdf(fixtureName: string, nonce = ''): Buffer {
  return Buffer.from(`%PDF-1.4\n%minta-fixture:${fixtureName}\n%nonce:${nonce}\n%%EOF\n`, 'latin1');
}

const FIXTURE_MARKER = /%minta-fixture:([a-z0-9-]+)/;

/** The fixture a fake PDF names, or null for any other file. */
export function fixtureNameOf(bytes: Buffer): string | null {
  return FIXTURE_MARKER.exec(bytes.subarray(0, 512).toString('latin1'))?.[1] ?? null;
}
