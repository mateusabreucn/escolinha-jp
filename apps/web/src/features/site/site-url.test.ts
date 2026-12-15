import { afterEach, describe, expect, it } from 'vitest';
import {
  getPublicSiteUrl,
  loadRuntimeConfig,
  parsePublicSiteUrl,
  resetRuntimeConfig,
} from './site-url';

const STAGING = 'https://hml.mateusdev.io';
const PRODUCTION = 'https://escolinhajp.com.br';

function configResponse(body: string, init: ResponseInit = {}): typeof fetch {
  return () => Promise.resolve(new Response(body, { status: 200, ...init }));
}

describe('parsePublicSiteUrl', () => {
  it.each([STAGING, PRODUCTION])('accepts the https address %s', (value) => {
    expect(parsePublicSiteUrl(value)).toBe(value);
  });

  it('keeps only the origin and trims spaces', () => {
    expect(parsePublicSiteUrl(`  ${PRODUCTION}/termos?x=1  `)).toBe(PRODUCTION);
  });

  it.each([
    undefined,
    null,
    42,
    '',
    '   ',
    'escolinhajp.com.br',
    'http://escolinhajp.com.br',
    'javascript:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    'https://user:pass@escolinhajp.com.br',
    'https://',
    'not a url',
  ])('rejects %j', (value) => {
    expect(parsePublicSiteUrl(value)).toBeNull();
  });
});

describe('runtime config', () => {
  afterEach(() => resetRuntimeConfig());

  it('falls back to the local site before the config is loaded', () => {
    expect(getPublicSiteUrl()).toBe('http://localhost:3100');
  });

  it.each([STAGING, PRODUCTION])('uses the site URL %s served at runtime', async (siteUrl) => {
    await loadRuntimeConfig(configResponse(JSON.stringify({ siteUrl })));
    expect(getPublicSiteUrl()).toBe(siteUrl);
  });

  it('requests /config.json without using the HTTP cache', async () => {
    let seen: { url: string; cache?: RequestCache } | undefined;
    await loadRuntimeConfig((input, init) => {
      seen = { url: input as string, cache: init?.cache };
      return Promise.resolve(new Response(JSON.stringify({ siteUrl: STAGING })));
    });
    expect(seen).toEqual({ url: '/config.json', cache: 'no-store' });
  });

  it.each([
    ['an HTTP error', configResponse('{}', { status: 404 })],
    ['an HTML page (the dev server)', configResponse('<!doctype html><html></html>')],
    ['a malformed body', configResponse('{"siteUrl": "https://')],
    ['a body without siteUrl', configResponse('{}')],
    ['a javascript: URL', configResponse('{"siteUrl":"javascript:alert(1)"}')],
    ['a plain HTTP URL', configResponse('{"siteUrl":"http://escolinhajp.com.br"}')],
    ['an empty value', configResponse('{"siteUrl":""}')],
    ['a network failure', () => Promise.reject(new TypeError('Failed to fetch'))],
  ])('keeps the fallback after %s', async (_name, fetchImpl) => {
    await loadRuntimeConfig(fetchImpl);
    expect(getPublicSiteUrl()).toBe('http://localhost:3100');
  });

  it('replaces an earlier value when the config is loaded again', async () => {
    await loadRuntimeConfig(configResponse(JSON.stringify({ siteUrl: STAGING })));
    await loadRuntimeConfig(configResponse(JSON.stringify({ siteUrl: PRODUCTION })));
    expect(getPublicSiteUrl()).toBe(PRODUCTION);
  });
});
