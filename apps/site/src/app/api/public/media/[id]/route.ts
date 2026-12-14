import { getApiInternalUrl } from '@/lib/api';

export const dynamic = 'force-dynamic';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FORWARDED_HEADERS = ['content-type', 'content-length', 'cache-control'] as const;

/**
 * Proxies public media from the API using `API_INTERNAL_URL` resolved at request time.
 * Never forwards client headers or cookies to the API.
 */
export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await context.params;
  if (!UUID_RE.test(id)) {
    return new Response(null, { status: 404 });
  }

  let upstream: Response;
  try {
    upstream = await fetch(`${getApiInternalUrl()}/api/public/media/${id}`, {
      method: 'GET',
      cache: 'no-store',
    });
  } catch {
    return new Response(null, { status: 502 });
  }

  const headers = new Headers();
  for (const name of FORWARDED_HEADERS) {
    const value = upstream.headers.get(name);
    if (value !== null) {
      headers.set(name, value);
    }
  }

  return new Response(upstream.body, {
    status: upstream.status,
    headers,
  });
}
