import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { perceivedDistance, type Vision } from './color-vision.ts';
import { contrastRatio } from './contrast.ts';
import {
  BROWSER_BAR_COLORS,
  COLOR_OPTIONS,
  SURFACES,
  THEMES,
  colorOf,
  panelTokens,
  type ColorOption,
  type Theme,
} from './panel-colors.ts';
import { buttonVariantPairs, panelPairs } from './panel-pairs.ts';

const read = (name: string) =>
  readFileSync(fileURLToPath(new URL(`./${name}`, import.meta.url)), 'utf8');
const css = `${read('tokens.css')}\n${read('panel-colors.css')}`;

const color = (theme: Theme, colors: ColorOption, name: string) =>
  colorOf(panelTokens(css, theme, colors), name);

const looks = THEMES.flatMap((theme) => COLOR_OPTIONS.map((colors) => ({ theme, colors })));

describe.each(looks)('$theme theme, $colors colours', ({ theme, colors }) => {
  describe.each(SURFACES)('on the %s surface', (surface) => {
    const tokens = panelTokens(css, theme, colors, surface);
    const pairs = [
      ...panelPairs,
      ...Object.entries(buttonVariantPairs).map(([name, pair]) => ({
        name: `button-${name}-hover`,
        text: pair.text,
        surface: pair.hoverSurface,
      })),
    ];
    it.each(pairs)('$name: $text on $surface meets AA', (pair) => {
      const ratio = contrastRatio(colorOf(tokens, pair.text), colorOf(tokens, pair.surface));
      expect(ratio).toBeGreaterThanOrEqual(4.5);
    });
  });
});

describe('the brand in the dark theme', () => {
  it('keeps Amarelo JP and its indigo exactly', () => {
    for (const theme of THEMES) {
      expect(color(theme, 'standard', 'accent')).toBe('#ffcc00');
      expect(color(theme, 'standard', 'accent-foreground')).toBe('#1e083f');
    }
  });

  it('keeps the hue of Azul JP in the buttons and in the header', () => {
    const hue = (hex: string) => {
      const [r = 0, g = 0, b = 0] = [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));
      // Blue is the strongest channel and red the weakest in every one of them.
      expect([Math.max(r, g, b), Math.min(r, g, b)]).toEqual([b, r]);
      return 240 - (60 * (g - r)) / (b - r);
    };
    const brand = hue(color('light', 'standard', 'primary'));
    for (const name of ['primary', 'primary-hover', 'header', 'link']) {
      expect(Math.abs(hue(color('dark', 'standard', name)) - brand), name).toBeLessThanOrEqual(6);
    }
  });

  it('lifts a floating layer above the page, and the hover above what it lies on', () => {
    const onBlack = (surface: (typeof SURFACES)[number], name: string) =>
      contrastRatio(colorOf(panelTokens(css, 'dark', 'standard', surface), name), '#000000');
    expect(onBlack('raised', 'background')).toBeGreaterThan(onBlack('page', 'background'));
    expect(onBlack('page', 'muted')).toBeGreaterThan(onBlack('page', 'background'));
    expect(onBlack('raised', 'muted')).toBeGreaterThan(onBlack('raised', 'background'));
  });
});

describe('the light theme', () => {
  it('looks as before: the panel tokens repeat the values the shared ones had', () => {
    const light = (name: string) => color('light', 'standard', name);
    expect(light('link')).toBe(light('primary'));
    expect(light('info')).toBe(light('primary'));
    expect(light('header')).toBe(light('primary'));
    expect(light('primary-hover')).toBe(light('surface-inverse'));
    expect(light('header-hover')).toBe(light('surface-inverse'));
    expect(light('danger-fill')).toBe(light('danger'));
    const raised = panelTokens(css, 'light', 'standard', 'raised');
    expect(colorOf(raised, 'background')).toBe('#ffffff');
    expect(colorOf(raised, 'muted')).toBe(light('muted'));
  });

  it('repeats the shared danger colour, and stays next to the shared green', () => {
    const shared = panelTokens(read('tokens.css'), 'light', 'standard');
    expect(color('light', 'standard', 'danger')).toBe(colorOf(shared, 'danger'));
    const green = perceivedDistance(
      color('light', 'standard', 'success'),
      colorOf(shared, 'success'),
      'normal',
    );
    expect(green).toBeLessThan(3);
  });
});

describe('colour options', () => {
  /** Below this two small marks look alike; the standard set falls to 1 to 8 where it fails. */
  const APART = 15;
  const STATUS = [
    ['success', 'danger'],
    ['success', 'info'],
    ['danger', 'info'],
    ['chart-training', 'chart-competition'],
  ] as const;
  const visions: Record<ColorOption, Vision[]> = {
    standard: ['normal'],
    'red-green': ['normal', 'protanopia', 'deuteranopia'],
    'blue-yellow': ['normal', 'tritanopia'],
  };

  it.each(
    looks.flatMap(({ theme, colors }) =>
      visions[colors].flatMap((vision) =>
        STATUS.map(([a, b]) => ({ theme, colors, vision, a, b })),
      ),
    ),
  )('$theme, $colors: $a and $b stay apart with $vision', ({ theme, colors, vision, a, b }) => {
    const distance = perceivedDistance(color(theme, colors, a), color(theme, colors, b), vision);
    expect(distance).toBeGreaterThanOrEqual(APART);
  });

  it.each(THEMES)('are needed: the standard set is not enough in the %s theme', (theme) => {
    const standard = (name: string) => color(theme, 'standard', name);
    expect(perceivedDistance(standard('success'), standard('danger'), 'deuteranopia')).toBeLessThan(
      APART / 2,
    );
    expect(perceivedDistance(standard('success'), standard('info'), 'tritanopia')).toBeLessThan(
      APART,
    );
  });

  it('change status and chart colours only', () => {
    const allowed = /^--color-(success|danger|danger-fill|info|chart-training|chart-competition)$/;
    for (const theme of THEMES) {
      const standard = panelTokens(css, theme, 'standard');
      for (const option of ['red-green', 'blue-yellow'] as const) {
        const changed = [...panelTokens(css, theme, option)].filter(
          ([name, value]) => standard.get(name) !== value,
        );
        expect(changed.length).toBeGreaterThan(0);
        for (const [name] of changed) expect(name).toMatch(allowed);
      }
    }
  });
});

describe('panel-colors.css', () => {
  it('maps every colour it adds to a Tailwind class', () => {
    const added = [...panelTokens(read('panel-colors.css'), 'light', 'standard').keys()].filter(
      (name) => name.startsWith('--color-') && !read('theme.css').includes(`var(${name})`),
    );
    expect(added.length).toBeGreaterThan(10);
    const mapping = /@theme inline\s*{([^}]*)}/.exec(read('panel-colors.css'))?.[1] ?? '';
    for (const name of added) expect(mapping).toContain(`${name}: var(${name});`);
  });

  it('gives the dark theme every colour that is a different one there', () => {
    const [light, dark] = THEMES.map((theme) => panelTokens(css, theme, 'standard'));
    const same = [...light!].filter(
      ([name, value]) => name.startsWith('--color-') && dark!.get(name) === value,
    );
    // Fixed by the brand (yellow, its indigo, the deep band, white on blue, the emblem's surface)
    // or legible on both (the fill of a delete button).
    expect(same.map(([name]) => name.slice('--color-'.length)).sort()).toEqual([
      'accent',
      'accent-foreground',
      'chart-competition',
      'danger-fill',
      'logo-surface',
      'primary-foreground',
      'surface-inverse',
      'surface-inverse-foreground',
    ]);
  });

  it('tells the browser which theme its own controls and scroll bars follow', () => {
    const source = read('panel-colors.css');
    expect(source).toMatch(/:root\s*{[^}]*color-scheme: light;/);
    expect(source).toMatch(/:root\[data-theme='dark'\]\s*{[^}]*color-scheme: dark;/);
  });

  it('paints the browser bar with the header of the theme', () => {
    for (const theme of THEMES) {
      expect(BROWSER_BAR_COLORS[theme]).toBe(color(theme, 'standard', 'header'));
    }
  });

  it('is for the panel only: the site imports neither it nor a file that does', () => {
    expect(read('theme.css') + read('tokens.css')).not.toContain('panel-colors');
    expect(read('panel.css')).toContain("@import './panel-colors.css'");
  });
});
