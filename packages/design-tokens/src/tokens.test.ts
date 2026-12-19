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

const PANEL_VARIABLES = [
  '--panel-text-xs',
  '--panel-text-sm',
  '--panel-text-base',
  '--panel-text-lg',
  '--panel-text-xl',
  '--panel-text-2xl',
  '--control-height',
  '--control-height-sm',
  '--focus-ring-width',
  '--focus-ring-offset',
];

describe('panel tokens', () => {
  const rootBlock = /:root\s*{([^}]*)}/.exec(read('tokens.css'))?.[1] ?? '';

  it.each(PANEL_VARIABLES)('tokens.css declares %s under :root', (name) => {
    expect(rootBlock).toMatch(new RegExp(`${name}\\s*:`));
  });

  it('sets the type scale to 12, 14, 16, 18, 22 and 28 px', () => {
    const px = (name: string) =>
      Number(new RegExp(`${name}:\\s*([\\d.]+)rem`).exec(rootBlock)?.[1]) * 16;
    expect(
      ['xs', 'sm', 'base', 'lg', 'xl', '2xl'].map((step) => px(`--panel-text-${step}`)),
    ).toEqual([12, 14, 16, 18, 22, 28]);
  });

  it('sets control heights to 36 px, and 32 px for row actions', () => {
    const px = (name: string) =>
      Number(new RegExp(`${name}:\\s*([\\d.]+)rem`).exec(rootBlock)?.[1]) * 16;
    expect([px('--control-height'), px('--control-height-sm')]).toEqual([36, 32]);
  });

  it('maps them in panel.css, which only the panel imports', () => {
    const css = read('panel.css');
    expect(css).toMatch(/@theme inline/);
    for (const name of PANEL_VARIABLES.filter((variable) => !variable.startsWith('--focus'))) {
      expect(css).toContain(`var(${name})`);
    }
    expect(read('theme.css')).not.toContain('--text-');
  });

  it("maps Tailwind's --text-* scale from the raw --panel-text-* values", () => {
    const css = read('panel.css');
    for (const step of ['xs', 'sm', 'base', 'lg', 'xl', '2xl']) {
      expect(css).toMatch(new RegExp(`--text-${step}:\\s*var\\(--panel-text-${step}\\)`));
    }
  });

  it('has no mapping in panel.css that reads a variable of its own name', () => {
    const selfReferences = [...read('panel.css').matchAll(/(--[\w-]+):\s*var\(\1\)/g)].map(
      (match) => match[1],
    );
    expect(selfReferences).toEqual([]);
  });
});
