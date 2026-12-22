/**
 * Every brand asset generated from the vector logos in `brand/logos/`. Paths are relative to the
 * repo root. `source` is a logo file name without `.svg`.
 * - contain: the logo fitted inside width × height on a transparent background
 * - maskable / opaque: the logo at `markHeight` px, centred on a solid Azul JP square
 * - copy: the SVG file as it is
 */
export type BrandOutput = {
  path: string;
  width: number;
  height: number;
  source: 'shield' | 'emblem';
  kind: 'contain' | 'maskable' | 'opaque' | 'copy';
  markHeight?: number;
};

/** `--color-primary` in tokens.css (Azul JP). */
export const BRAND_BLUE = '#004FA6';

/*
 * Maskable safe zone: a circle of radius 40% (204.8 px at 512). The shield fills a square box, so
 * its corners sit at (±h/2, ±h/2) from the centre and h must stay under 289 px. 270 leaves a margin.
 * Every icon uses the client's original shield, unchanged (no simplified small version).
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
    markHeight: 270,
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
    width: 64,
    height: 64,
    source: 'shield',
    kind: 'contain',
  },
  {
    path: 'apps/web/public/brand/shield.svg',
    width: 128,
    height: 128,
    source: 'shield',
    kind: 'copy',
  },
  {
    path: 'apps/web/public/brand/emblem.svg',
    width: 192,
    height: 204,
    source: 'emblem',
    kind: 'copy',
  },
  {
    path: 'apps/site/src/app/icon.png',
    width: 32,
    height: 32,
    source: 'shield',
    kind: 'contain',
  },
  {
    path: 'apps/site/src/app/apple-icon.png',
    width: 180,
    height: 180,
    source: 'shield',
    kind: 'opaque',
    markHeight: 132,
  },
  {
    path: 'apps/site/public/brand/shield.svg',
    width: 128,
    height: 128,
    source: 'shield',
    kind: 'copy',
  },
];
