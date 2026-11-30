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

const IMAGE_SIGNATURES = {
  'image/png': Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  'image/jpeg': Buffer.from([0xff, 0xd8, 0xff, 0xe0]),
} as const;

/**
 * Builds the bytes of a fake screenshot that names a fixture, like
 * {@link fixturePdf}: a real image signature (so uploads accept it) followed
 * by the fixture marker. Screenshots of one Statement name the same fixture;
 * the fake reads the first one.
 */
export function fixtureImage(
  fixtureName: string,
  mediaType: keyof typeof IMAGE_SIGNATURES = 'image/png',
  nonce = '',
): Buffer {
  return Buffer.concat([
    IMAGE_SIGNATURES[mediaType],
    Buffer.from(`\n%minta-fixture:${fixtureName}\n%nonce:${nonce}\n`, 'latin1'),
  ]);
}

const FIXTURE_MARKER =/%minta-fixture:([a-z0-9-]+)/;

/**
 * The fixture a fake PDF names, or null for any other file. The whole file
 * is searched: in a real PDF (see `encryptedFixturePdf`) the name sits in the
 * page content, past the header.
 */
export function fixtureNameOf(bytes: Buffer): string | null {
  return FIXTURE_MARKER.exec(bytes.toString('latin1'))?.[1] ?? null;
}
