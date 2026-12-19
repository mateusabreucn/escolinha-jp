import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { contrastRatio } from './contrast.ts';
import { buttonVariantPairs, panelPairs } from './panel-pairs.ts';

const css = readFileSync(fileURLToPath(new URL('./tokens.css', import.meta.url)), 'utf8');

function token(name: string): string {
  const value = new RegExp(`--color-${name}:\\s*(#[0-9a-fA-F]{6})\\s*;`).exec(css)?.[1];
  if (!value) throw new Error(`--color-${name} is not a #RRGGBB value in tokens.css`);
  return value;
}

describe('contrastRatio', () => {
  it('computes the WCAG ratio of Azul JP on white', () => {
    expect(contrastRatio('#004FA6', '#FFFFFF')).toBeCloseTo(7.87, 1);
  });

  it('computes the WCAG ratio of Amarelo JP on white', () => {
    expect(contrastRatio('#FFCC00', '#FFFFFF')).toBeCloseTo(1.51, 1);
  });

  it('does not depend on argument order', () => {
    expect(contrastRatio('#FFFFFF', '#004FA6')).toBe(contrastRatio('#004FA6', '#FFFFFF'));
  });

  it('rejects values that are not #RRGGBB', () => {
    expect(() => contrastRatio('#FFF', '#000000')).toThrow('#RRGGBB');
  });
});

describe('brand colours', () => {
  // The client's identity (Branding v3): the blue and yellow of their applications and the
  // indigo of the emblem. They are fixed by the logo and the uniforms, not chosen here.
  it.each([
    ['primary', '#004fa6'],
    ['accent', '#ffcc00'],
    ['accent-foreground', '#1e083f'],
    ['foreground', '#1e083f'],
  ])('--color-%s is %s', (name, value) => {
    expect(token(name).toLowerCase()).toBe(value);
  });
});

describe('token pairs meet WCAG AA (4.5:1)', () => {
  it.each([
    ['foreground', 'background'],
    ['primary-foreground', 'primary'],
    ['accent-foreground', 'accent'],
    ['muted-foreground', 'background'],
    ['muted-foreground', 'muted'],
    ['primary', 'muted'],
    ['ring', 'background'],
    ['accent', 'primary'],
    ['accent', 'surface-inverse'],
    ['surface-inverse-foreground', 'surface-inverse'],
  ])('%s on %s', (text, surface) => {
    expect(contrastRatio(token(text), token(surface))).toBeGreaterThanOrEqual(4.5);
  });
});

describe('panel pairs (DEV-329) meet WCAG AA (4.5:1)', () => {
  it.each(panelPairs.map((pair) => [pair.name, pair.text, pair.surface] as const))(
    '%s: %s on %s',
    (_name, text, surface) => {
      expect(contrastRatio(token(text), token(surface))).toBeGreaterThanOrEqual(4.5);
    },
  );

  it.each(Object.entries(buttonVariantPairs))(
    'the %s button keeps AA on its hover surface',
    (_variant, pair) => {
      expect(contrastRatio(token(pair.text), token(pair.hoverSurface))).toBeGreaterThanOrEqual(4.5);
    },
  );

  it('lists the active navigation item as indigo on yellow', () => {
    expect(panelPairs).toContainEqual(
      expect.objectContaining({ name: 'nav-active', text: 'accent-foreground', surface: 'accent' }),
    );
  });
});
