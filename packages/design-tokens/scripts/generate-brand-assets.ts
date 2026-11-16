/**
 * Generates every brand asset in BRAND_OUTPUTS from the images in `brand/source/`.
 * Run with `pnpm brand:assets`. The outputs are committed; re-running must leave git clean.
 */
import { copyFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { BRAND_INDIGO, BRAND_OUTPUTS, type BrandOutput } from './brand-outputs.ts';

const packageRoot = fileURLToPath(new URL('../', import.meta.url));
const repoRoot = join(packageRoot, '..', '..');
const sources = {
  shield: join(packageRoot, 'brand/source/shield.webp'),
  emblem: join(packageRoot, 'brand/source/emblem.webp'),
};
const transparent = { r: 0, g: 0, b: 0, alpha: 0 };
const png = { compressionLevel: 9 };

async function generate(output: BrandOutput): Promise<void> {
  const source = sources[output.source];
  const target = join(repoRoot, output.path);
  mkdirSync(dirname(target), { recursive: true });

  if (output.kind === 'copy') {
    copyFileSync(source, target);
    return;
  }
  if (output.kind === 'contain') {
    await sharp(source)
      .resize(output.width, output.height, { fit: 'contain', background: transparent })
      .png(png)
      .toFile(target);
    return;
  }
  if (!output.markHeight) throw new Error(`${output.path}: markHeight is required`);
  const mark = await sharp(source).resize({ height: output.markHeight }).png().toBuffer();
  await sharp({
    create: { width: output.width, height: output.height, channels: 4, background: BRAND_INDIGO },
  })
    .composite([{ input: mark, gravity: 'centre' }])
    .flatten({ background: BRAND_INDIGO })
    .png(png)
    .toFile(target);
}

for (const output of BRAND_OUTPUTS) {
  await generate(output);
  console.log(`wrote ${output.path}`);
}
