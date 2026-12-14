import { describe, expect, it } from 'vitest';
import { isSiteHttpsUrl, SITE_URL_MAX_LENGTH, siteHttpsUrlSchema } from './url.js';

describe('the https-only URL rule (M9-D14)', () => {
  it.each([
    'https://www.instagram.com/escolinhajp/',
    'https://maps.app.goo.gl/abc123',
    'https://example.org/inscricao?lote=1#topo',
    'https://example.org:8443/path',
    'HTTPS://EXAMPLE.ORG/',
  ])('accepts %s', (value) => {
    expect(isSiteHttpsUrl(value)).toBe(true);
    expect(siteHttpsUrlSchema.safeParse(value).success).toBe(true);
  });

  it.each([
    ['http, not https', 'http://example.org/'],
    ['javascript scheme', 'javascript:alert(1)'],
    ['data scheme', 'data:text/html,<script>alert(1)</script>'],
    ['protocol-relative', '//example.org/'],
    ['relative path', '/inscricao'],
    ['no scheme', 'example.org/inscricao'],
    ['no host', 'https://'],
    ['no host, only a path', 'https:///path'],
    ['credentials: user and password', 'https://user:secret@example.org/'],
    ['credentials: user only', 'https://user@example.org/'],
    ['credentials: empty user', 'https://@example.org/'],
    ['whitespace inside', 'https://example.org/a b'],
    ['leading whitespace', ' https://example.org/'],
    ['control character', 'https://example.org/\u0000'],
    ['backslash host trick', 'https://example.org\\@evil.test/'],
    ['empty', ''],
  ])('refuses %s', (_name, value) => {
    expect(isSiteHttpsUrl(value)).toBe(false);
    expect(siteHttpsUrlSchema.safeParse(value).success).toBe(false);
  });

  it('allows up to 500 characters and refuses 501', () => {
    const prefix = 'https://example.org/';
    const ok = prefix + 'a'.repeat(SITE_URL_MAX_LENGTH - prefix.length);
    expect(ok).toHaveLength(500);
    expect(isSiteHttpsUrl(ok)).toBe(true);
    expect(isSiteHttpsUrl(ok + 'a')).toBe(false);
  });
});
