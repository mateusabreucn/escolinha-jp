/**
 * Generates every brand asset in BRAND_OUTPUTS from the vector logos in `brand/logos/`.
 * Run with `pnpm brand:assets`. The outputs are committed; re-running must leave git clean.
 */
import { copyFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { BRAND_BLUE, BRAND_OUTPUTS, type BrandOutput } from './brand-outputs.ts';

const packageRoot = fileURLToPath(new URL('../', import.meta.url));
const repoRoot = join(packageRoot, '..', '..');
const logo = (name: BrandOutput['source']) => join(packageRoot, 'brand/logos', `${name}.svg`);
/* Rasterise the SVG at 8× its box (the shield is 128 × 128, so 1024 × 1024) before scaling down. */
const svg = (output: BrandOutput) => sharp(logo(output.source), { density: 72 * 8 });
const transparent = { r: 0, g: 0, b: 0, alpha: 0 };
const png = { compressionLevel: 9 };

async function generate(output: BrandOutput): Promise<void> {
  const target = join(repoRoot, output.path);
  mkdirSync(dirname(target), { recursive: true });

  if (output.kind === 'copy') {
    copyFileSync(logo(output.source), target);
    return;
  }
  if (output.kind === 'contain') {
    await svg(output)
      .resize(output.width, output.height, { fit: 'contain', background: transparent })
      .png(png)
      .toFile(target);
    return;
  }
  if (!output.markHeight) throw new Error(`${output.path}: markHeight is required`);
  const mark = await svg(output).resize({ height: output.markHeight }).png().toBuffer();
  await sharp({
    create: { width: output.width, height: output.height, channels: 4, background: BRAND_BLUE },
  })
    .composite([{ input: mark, gravity: 'centre' }])
    .flatten({ background: BRAND_BLUE })
    .png(png)
    .toFile(target);
}

for (const output of BRAND_OUTPUTS) {
  await generate(output);
  console.log(`wrote ${output.path}`);
}
