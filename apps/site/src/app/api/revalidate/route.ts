import { createHash, timingSafeEqual } from 'node:crypto';
import { revalidateTag } from 'next/cache';
import { SITE_CACHE_TAG } from '@/lib/api';

const UNAUTHORIZED_BODY = JSON.stringify({ error: 'unauthorized' });

function sha256(value: string): Buffer {
  return createHash('sha256').update(value, 'utf8').digest();
}

/**
 * Compares the provided header against `SITE_REVALIDATE_SECRET` in constant time.
 * Both sides are hashed with SHA-256 first so `timingSafeEqual` always receives 32-byte buffers
 * regardless of input length and never leaks the secret's length or presence.
 */
function isValidSecret(provided: string | null, configured: string | undefined): boolean {
  const expected = configured?.trim() ?? '';
  const candidate = provided ?? '';
  const expectedHash = sha256(expected);
  const candidateHash = sha256(candidate);
  const equal = timingSafeEqual(candidateHash, expectedHash);
  return expected.length > 0 && equal;
}

function unauthorizedResponse(): Response {
  return new Response(UNAUTHORIZED_BODY, {
    status: 401,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    },
  });
}

/**
 * On-demand cache invalidation called by the API after any public content change (M9-D12).
 * Refuses every request with an identical 401 body when the secret is unset, missing or wrong.
 */
export function POST(request: Request): Promise<Response> {
  const provided = request.headers.get('x-revalidate-secret');
  const configured = process.env.SITE_REVALIDATE_SECRET;

  if (!isValidSecret(provided, configured)) {
    return Promise.resolve(unauthorizedResponse());
  }

  revalidateTag(SITE_CACHE_TAG, { expire: 0 });
  return Promise.resolve(
    new Response(JSON.stringify({ revalidated: true }), {
      status: 200,
      headers: {
        'content-type': 'application/json; charset=utf-8',
        'cache-control': 'no-store',
      },
    }),
  );
}
