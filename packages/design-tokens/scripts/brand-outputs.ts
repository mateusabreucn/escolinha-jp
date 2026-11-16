/**
 * Every brand asset generated from `brand/source/`. Paths are relative to the repo root.
 * - contain: the source fitted inside width × height on a transparent background
 * - maskable / opaque: the shield at `markHeight` px, centred on a solid indigo square
 * - copy: the source file as it is
 */
export type BrandOutput = {
  path: string;
  width: number;
  height: number;
  source: 'shield' | 'emblem';
  kind: 'contain' | 'maskable' | 'opaque' | 'copy';
  markHeight?: number;
};

export const BRAND_INDIGO = '#1E0A40';

/*
 * Maskable safe zone: a circle of radius 40% (204.8 px at 512). The shield's top corners sit at
 * (±0.414h, h/2) from the centre, so its height must stay under 315 px. 300 leaves a margin.
 */
export const BRAND_OUTPUTS: readonly BrandOutput[] = [
  {
    path: 'apps/web/public/icons/icon-192.png',
    width: 192,
    height: 192,
    source: 'shield',
    kind: 'contain',
  },
  {
    path: 'apps/web/public/icons/icon-512.png',
    width: 512,
    height: 512,
    source: 'shield',
    kind: 'contain',
  },
  {
    path: 'apps/web/public/icons/maskable-512.png',
    width: 512,
    height: 512,
    source: 'shield',
    kind: 'maskable',
    markHeight: 300,
  },
  {
    path: 'apps/web/public/icons/apple-touch-icon-180.png',
    width: 180,
    height: 180,
    source: 'shield',
    kind: 'opaque',
    markHeight: 132,
  },
  {
    path: 'apps/web/public/icons/favicon-32.png',
    width: 32,
    height: 32,
    source: 'shield',
    kind: 'contain',
  },
  {
    path: 'apps/web/public/icons/favicon-16.png',
    width: 16,
    height: 16,
    source: 'shield',
    kind: 'contain',
  },
  {
    path: 'apps/web/public/brand/shield-mark.png',
    width: 53,
    height: 64,
    source: 'shield',
    kind: 'contain',
  },
  {
    path: 'apps/web/public/brand/emblem.webp',
    width: 152,
    height: 149,
    source: 'emblem',
    kind: 'copy',
  },
  { path: 'apps/site/src/app/icon.png', width: 32, height: 32, source: 'shield', kind: 'contain' },
  {
    path: 'apps/site/src/app/apple-icon.png',
    width: 180,
    height: 180,
    source: 'shield',
    kind: 'opaque',
    markHeight: 132,
  },
  {
    path: 'apps/site/public/brand/emblem.webp',
    width: 152,
    height: 149,
    source: 'emblem',
    kind: 'copy',
  },
];
