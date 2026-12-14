import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const revalidateTagMock = vi.fn<(tag: string, profile?: unknown) => void>();

vi.mock('next/cache', () => ({
  revalidateTag: (tag: string, profile?: unknown) => revalidateTagMock(tag, profile),
}));

import { POST } from './route';

function makeRequest(secret?: string): Request {
  const headers = new Headers();
  if (secret !== undefined) {
    headers.set('x-revalidate-secret', secret);
  }
  return new Request('http://localhost:3100/api/revalidate', {
    method: 'POST',
    headers,
  });
}

describe('POST /api/revalidate', () => {
  const originalSecret = process.env.SITE_REVALIDATE_SECRET;

  beforeEach(() => {
    revalidateTagMock.mockReset();
    process.env.SITE_REVALIDATE_SECRET = 'super-secret-revalidate-token-32bytes';
  });

  afterEach(() => {
    if (originalSecret === undefined) {
      delete process.env.SITE_REVALIDATE_SECRET;
    } else {
      process.env.SITE_REVALIDATE_SECRET = originalSecret;
    }
  });

  it('revalidates the site tag and returns 200 when the secret matches', async () => {
    const res = await POST(makeRequest('super-secret-revalidate-token-32bytes'));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ revalidated: true });
    expect(revalidateTagMock).toHaveBeenCalledTimes(1);
    expect(revalidateTagMock).toHaveBeenCalledWith('site', { expire: 0 });
  });

  it('returns 401 with the same body when the secret is wrong, different length, empty or missing', async () => {
    const wrongSameLength = await POST(makeRequest('super-secret-revalidate-token-XXXXXXX'));
    const wrongShort = await POST(makeRequest('short'));
    const emptyHeader = await POST(makeRequest(''));
    const missingHeader = await POST(makeRequest());

    const bodies = await Promise.all([
      wrongSameLength.text(),
      wrongShort.text(),
      emptyHeader.text(),
      missingHeader.text(),
    ]);

    for (const res of [wrongSameLength, wrongShort, emptyHeader, missingHeader]) {
      expect(res.status).toBe(401);
      expect(res.headers.get('cache-control')).toBe('no-store');
    }
    expect(new Set(bodies).size).toBe(1);
    expect(JSON.parse(bodies[0])).toEqual({ error: 'unauthorized' });
    expect(revalidateTagMock).not.toHaveBeenCalled();
  });

  it('refuses every call with 401 when SITE_REVALIDATE_SECRET is unset or blank', async () => {
    delete process.env.SITE_REVALIDATE_SECRET;
    const whenUnset = await POST(makeRequest('anything'));
    expect(whenUnset.status).toBe(401);
    const unsetBody = await whenUnset.text();

    process.env.SITE_REVALIDATE_SECRET = '   ';
    const whenBlank = await POST(makeRequest('   '));
    expect(whenBlank.status).toBe(401);
    expect(await whenBlank.text()).toBe(unsetBody);

    expect(revalidateTagMock).not.toHaveBeenCalled();
  });
});
