import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { build } from 'vite';

const root = join(import.meta.dirname, '..');

describe('built service worker', () => {
  let outDir: string;
  let swSource: string;
  let precached: string[];

  beforeAll(async () => {
    outDir = await mkdtemp(join(tmpdir(), 'escolinha-web-sw-'));
    await build({
      root,
      configFile: join(root, 'vite.config.ts'),
      mode: 'production',
      logLevel: 'silent',
      build: { outDir, emptyOutDir: true, reportCompressedSize: false },
    });
    swSource = await readFile(join(outDir, 'sw.js'), 'utf8');
    precached = [...swSource.matchAll(/"?url"?:\s*"([^"]+)"/g)].map((match) => match[1] ?? '');
  }, 120_000);

  afterAll(async () => {
    await rm(outDir, { recursive: true, force: true });
  });

  it('precaches the header shield image', () => {
    expect(precached).toContain('brand/shield-mark.png');
  });

  it('precaches the login shield image', () => {
    expect(precached).toContain('brand/shield.svg');
  });

  it('precaches the theme script: the panel opens in the chosen theme offline too', () => {
    expect(precached).toContain('theme.js');
  });

  it('precaches every woff2 font the build emits', async () => {
    const emitted = (await readdir(join(outDir, 'assets'))).filter((file) =>
      file.endsWith('.woff2'),
    );
    expect(emitted.length).toBeGreaterThan(0);
    for (const font of emitted) {
      expect(precached).toContain(`assets/${font}`);
    }
  });

  it('precaches nothing under /api', () => {
    expect(precached.filter((url) => url.startsWith('api/') || url.startsWith('/api/'))).toEqual(
      [],
    );
  });

  it('registers no runtime caching strategy, so no /api response is ever cached', () => {
    expect(swSource).not.toMatch(/CacheFirst|NetworkFirst|StaleWhileRevalidate|CacheOnly/);
  });

  it('keeps /api navigations out of the app-shell fallback', () => {
    expect(swSource).toMatch(/denylist:\s*\[\s*\/\^\\\/api\\\/\//);
  });
});
