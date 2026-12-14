import postgres from 'postgres';

export const site = 'http://localhost:3100';

/**
 * Shared test secret for `POST /api/revalidate` during E2E runs.
 * Passed to both `apps/api` (`SITE_REVALIDATE_SECRET`) and `apps/site` in `playwright.config.ts`.
 */
export const siteRevalidateSecret =
  process.env.SITE_REVALIDATE_SECRET ?? 'e2e-test-revalidate-secret';

const databaseUrl =
  process.env.DATABASE_URL ?? 'postgres://escolinha:escolinha@localhost:54329/escolinha';

// Arbitrary fixed key for serializing singleton `site_settings` mutations across mobile/desktop workers.
const SITE_SETTINGS_LOCK_KEY = 907307;

/**
 * Runs `fn` while holding a Postgres session advisory lock so parallel Playwright projects
 * (`mobile` and `desktop`) never clobber the singleton `site_settings` row or site cache.
 */
export async function withSiteLock<T>(fn: () => Promise<T>): Promise<T> {
  const sql = postgres(databaseUrl, { max: 1 });
  try {
    await sql`select pg_advisory_lock(${SITE_SETTINGS_LOCK_KEY})`;
    try {
      return await fn();
    } finally {
      await sql`select pg_advisory_unlock(${SITE_SETTINGS_LOCK_KEY})`;
    }
  } finally {
    await sql.end();
  }
}

/**
 * Parses JPEG markers before the image scan (`0xFF 0xDA`) and reports whether an APP1 (`0xFF 0xE1`)
 * EXIF segment or `Exif\0\0` signature is present in the bytes.
 */
export function hasJpegExif(bytes: Buffer): boolean {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) {
    throw new Error('Expected a JPEG buffer starting with SOI (0xFF 0xD8).');
  }

  let offset = 2;
  while (offset + 1 < bytes.length) {
    if (bytes[offset] !== 0xff) break;
    while (offset < bytes.length && bytes[offset] === 0xff) offset += 1;
    if (offset >= bytes.length) break;

    const marker = bytes[offset]!;
    offset += 1;

    // SOS (start of scan) or EOI (end of image): no metadata markers follow.
    if (marker === 0xda || marker === 0xd9) break;
    // Standalone markers with no length payload (RST0-RST7, TEM).
    if ((marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) continue;

    if (offset + 2 > bytes.length) break;
    const segmentLength = bytes.readUInt16BE(offset);
    if (segmentLength < 2 || offset + segmentLength > bytes.length) break;

    if (marker === 0xe1) {
      return true;
    }
    offset += segmentLength;
  }

  return bytes.includes(Buffer.from('Exif\0\0', 'ascii'));
}

/**
 * Extracts `/api/public/media/<id>` from either a direct `src` attribute or Next's `/_next/image`
 * optimizer URL.
 */
export function extractPublicMediaPath(src: string): string {
  const parsed = new URL(src, site);
  const target =
    parsed.pathname === '/_next/image' ? (parsed.searchParams.get('url') ?? '') : parsed.pathname;
  if (!/^\/api\/public\/media\/[0-9a-f-]+$/i.test(target)) {
    throw new Error(`Expected a public media route URL, got "${src}" (resolved "${target}").`);
  }
  return target;
}
