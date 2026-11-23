import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const read = (name: string) =>
  readFileSync(fileURLToPath(new URL(`./${name}`, import.meta.url)), 'utf8');

const REQUIRED_VARIABLES = [
  '--color-primary',
  '--color-primary-foreground',
  '--color-accent',
  '--color-accent-foreground',
  '--color-ring',
  '--color-background',
  '--color-foreground',
  '--color-muted',
  '--color-muted-foreground',
  '--color-border',
  '--color-surface-inverse',
  '--color-surface-inverse-foreground',
  '--color-success',
  '--color-danger',
  '--font-sans',
  '--font-display',
  '--radius-sm',
  '--radius-md',
  '--radius-lg',
  '--shadow-sm',
  '--shadow-md',
];

describe('tokens.css', () => {
  const css = read('tokens.css');
  const rootBlock = /:root\s*{([^}]*)}/.exec(css)?.[1] ?? '';

  it.each(REQUIRED_VARIABLES)('declares %s under :root', (name) => {
    expect(rootBlock).toMatch(new RegExp(`${name}\\s*:`));
  });
});

describe('theme.css', () => {
  it('maps every token to a Tailwind theme variable inside @theme inline', () => {
    const css = read('theme.css');
    expect(css).toMatch(/@theme inline/);
    for (const name of REQUIRED_VARIABLES) {
      expect(css).toContain(`var(${name})`);
    }
  });
});
