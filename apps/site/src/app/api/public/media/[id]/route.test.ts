import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GET } from './route';

const VALID_UUID = '00000000-0000-4000-8000-000000000001';

function makeRequest(id: string, headers?: HeadersInit): Request {
  return new Request(`http://localhost:3100/api/public/media/${encodeURIComponent(id)}`, {
    method: 'GET',
    headers,
  });
}

function makeContext(id: string): { params: Promise<{ id: string }> } {
  return { params: Promise.resolve({ id }) };
}

describe('GET /api/public/media/[id]', () => {
  const originalApiInternalUrl = process.env.API_INTERNAL_URL;
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    process.env.API_INTERNAL_URL = 'http://api.internal:3000';
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    if (originalApiInternalUrl === undefined) {
      delete process.env.API_INTERNAL_URL;
    } else {
      process.env.API_INTERNAL_URL = originalApiInternalUrl;
    }
  });

  it('streams the API response and forwards status, content-type, content-length and cache-control', async () => {
    const imageBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(imageBytes);
        controller.close();
      },
    });
    fetchMock.mockResolvedValueOnce(
      new Response(stream, {
        status: 200,
        headers: {
          'content-type': 'image/png',
          'content-length': String(imageBytes.byteLength),
          'cache-control': 'public, max-age=31536000, immutable',
          'x-internal-secret': 'do-not-forward',
        },
      }),
    );

    const res = await GET(makeRequest(VALID_UUID), makeContext(VALID_UUID));

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      `http://api.internal:3000/api/public/media/${VALID_UUID}`,
    );
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('image/png');
    expect(res.headers.get('content-length')).toBe(String(imageBytes.byteLength));
    expect(res.headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
    expect(res.headers.get('x-internal-secret')).toBeNull();
    const received = new Uint8Array(await res.arrayBuffer());
    expect(received).toEqual(imageBytes);
  });

  it('reads API_INTERNAL_URL at request time rather than module load time', async () => {
    process.env.API_INTERNAL_URL = 'http://runtime-api:4567/';
    fetchMock.mockResolvedValueOnce(
      new Response(new Uint8Array([1, 2, 3]), {
        status: 200,
        headers: { 'content-type': 'image/webp' },
      }),
    );

    const res = await GET(makeRequest(VALID_UUID), makeContext(VALID_UUID));

    expect(res.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      `http://runtime-api:4567/api/public/media/${VALID_UUID}`,
    );
  });

  it('returns 404 without calling the API when id is not a uuid', async () => {
    for (const invalidId of ['not-a-uuid', '../secret', '12345', '', `${VALID_UUID}/extra`]) {
      const res = await GET(makeRequest(invalidId), makeContext(invalidId));
      expect(res.status).toBe(404);
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('forwards upstream 404 status', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ error: 'not_found' }), {
        status: 404,
        headers: { 'content-type': 'application/json' },
      }),
    );

    const res = await GET(makeRequest(VALID_UUID), makeContext(VALID_UUID));

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(res.status).toBe(404);
  });

  it('returns 502 with an empty body when the API cannot be reached', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('fetch failed'));

    const res = await GET(makeRequest(VALID_UUID), makeContext(VALID_UUID));

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(res.status).toBe(502);
    expect(await res.text()).toBe('');
  });

  it('passes no cookie or other client header to the API', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(new Uint8Array([0xff, 0xd8]), {
        status: 200,
        headers: { 'content-type': 'image/jpeg' },
      }),
    );

    await GET(
      makeRequest(VALID_UUID, {
        cookie: 'session=secret-session-token',
        authorization: 'Bearer secret',
        'x-forwarded-for': '203.0.113.10',
        'x-custom-client': 'value',
      }),
      makeContext(VALID_UUID),
    );

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const init = fetchMock.mock.calls[0]?.[1];
    const forwardedHeaders = new Headers(init?.headers);
    expect(forwardedHeaders.get('cookie')).toBeNull();
    expect(forwardedHeaders.get('authorization')).toBeNull();
    expect(forwardedHeaders.get('x-forwarded-for')).toBeNull();
    expect(forwardedHeaders.get('x-custom-client')).toBeNull();
    expect([...forwardedHeaders.keys()]).toEqual([]);
  });
});
