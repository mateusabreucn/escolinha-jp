import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { BRAND_OUTPUTS } from '../scripts/brand-outputs.ts';

const repoRoot = fileURLToPath(new URL('../../../', import.meta.url));
const BLUE = [0x00, 0x4f, 0xa6];

describe('generated brand assets', () => {
  it.each(BRAND_OUTPUTS.map((output) => [output.path, output] as const))(
    '%s exists with the expected size',
    async (path, output) => {
      const file = join(repoRoot, path);
      expect(existsSync(file)).toBe(true);
      const metadata = await sharp(file).metadata();
      expect([metadata.width, metadata.height]).toEqual([output.width, output.height]);
    },
  );

  it('every icon and brand file the panel references is a generated output', () => {
    const referenced = ['apps/web/vite.config.ts', 'apps/web/index.html'].flatMap((file) =>
      [...readFileSync(join(repoRoot, file), 'utf8').matchAll(/\/(?:icons|brand)\/[\w.-]+/g)].map(
        (match) => `apps/web/public${match[0]}`,
      ),
    );
    const generated = BRAND_OUTPUTS.map((output) => output.path);
    expect(referenced.length).toBeGreaterThanOrEqual(6);
    for (const path of referenced) expect(generated).toContain(path);
  });

  it('maskable icon keeps the shield inside the safe zone', async () => {
    const { data, info } = await sharp(join(repoRoot, 'apps/web/public/icons/maskable-512.png'))
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    const safeRadius = 0.4 * info.width;
    const outside: string[] = [];
    for (let y = 0; y < info.height; y++) {
      for (let x = 0; x < info.width; x++) {
        if (Math.hypot(x + 0.5 - info.width / 2, y + 0.5 - info.height / 2) <= safeRadius) continue;
        const offset = (y * info.width + x) * info.channels;
        const pixel = [data[offset], data[offset + 1], data[offset + 2], data[offset + 3]];
        if (pixel.join() !== [...BLUE, 255].join()) outside.push(`${x},${y}`);
      }
    }
    expect(outside).toEqual([]);
  });

  it('every output is rendered from a vector logo in brand/logos', () => {
    for (const output of BRAND_OUTPUTS) {
      expect(
        existsSync(join(repoRoot, 'packages/design-tokens/brand/logos', `${output.source}.svg`)),
      ).toBe(true);
    }
  });

  it('apple touch icons are opaque', async () => {
    for (const path of [
      'apps/web/public/icons/apple-touch-icon-180.png',
      'apps/site/src/app/apple-icon.png',
    ]) {
      const stats = await sharp(join(repoRoot, path)).stats();
      expect(stats.isOpaque).toBe(true);
    }
  });
});
