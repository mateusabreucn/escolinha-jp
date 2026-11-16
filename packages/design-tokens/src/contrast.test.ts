import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { contrastRatio } from './contrast.ts';

const css = readFileSync(fileURLToPath(new URL('./tokens.css', import.meta.url)), 'utf8');

function token(name: string): string {
  const value = new RegExp(`--color-${name}:\\s*(#[0-9a-fA-F]{6})\\s*;`).exec(css)?.[1];
  if (!value) throw new Error(`--color-${name} is not a #RRGGBB value in tokens.css`);
  return value;
}

describe('contrastRatio', () => {
  it('computes the WCAG ratio of indigo on white', () => {
    expect(contrastRatio('#1E0A40', '#FFFFFF')).toBeCloseTo(17.91, 1);
  });

  it('computes the WCAG ratio of yellow on white', () => {
    expect(contrastRatio('#FEF100', '#FFFFFF')).toBeCloseTo(1.18, 1);
  });

  it('does not depend on argument order', () => {
    expect(contrastRatio('#FFFFFF', '#1E0A40')).toBe(contrastRatio('#1E0A40', '#FFFFFF'));
  });

  it('rejects values that are not #RRGGBB', () => {
    expect(() => contrastRatio('#FFF', '#000000')).toThrow('#RRGGBB');
  });
});

describe('token pairs meet WCAG AA (4.5:1)', () => {
  it.each([
    ['foreground', 'background'],
    ['primary-foreground', 'primary'],
    ['accent-foreground', 'accent'],
    ['muted-foreground', 'background'],
    ['muted-foreground', 'muted'],
  ])('%s on %s', (text, surface) => {
    expect(contrastRatio(token(text), token(surface))).toBeGreaterThanOrEqual(4.5);
  });
});
