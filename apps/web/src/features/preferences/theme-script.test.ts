import { COLOR_OPTIONS } from '@escolinha/design-tokens/panel-colors';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  PREFERENCES_KEY,
  TEXT_SIZES,
  THEME_CHOICES,
  applyPreferences,
  parsePreferences,
} from './preferences';
import { mockDeviceTheme, resetPreferences } from './test-device';

/*
 * `public/theme.js` runs before the app and the CSS, so it cannot share code with `preferences.ts`.
 * These tests hold the two together: for anything the storage may hold, both leave the page the same.
 */
const WEB = join(import.meta.dirname, '..', '..', '..');
const script = readFileSync(join(WEB, 'public', 'theme.js'), 'utf8');
const html = readFileSync(join(WEB, 'index.html'), 'utf8');

// What the browser does with a classic script.
const runScript = () => window.eval(script) as unknown;

function look() {
  const root = document.documentElement;
  return {
    theme: root.dataset.theme,
    colors: root.dataset.colors ?? null,
    fontSize: root.style.fontSize,
    largeText: 'largeText' in root.dataset,
    bar: document.querySelector('meta[name="theme-color"]')?.getAttribute('content'),
  };
}

beforeEach(resetPreferences);
afterEach(() => {
  vi.restoreAllMocks();
  resetPreferences();
});

function expectSameLook(raw: string | null) {
  resetPreferences();
  applyPreferences(parsePreferences(raw));
  const expected = look();

  resetPreferences();
  if (raw !== null) localStorage.setItem(PREFERENCES_KEY, raw);
  runScript();
  expect(look()).toEqual(expected);
}

const combinations = THEME_CHOICES.flatMap((theme) =>
  TEXT_SIZES.flatMap((textSize) => COLOR_OPTIONS.map((colors) => ({ theme, textSize, colors }))),
);

describe('theme.js', () => {
  it.each(['light', 'dark'] as const)(
    'gives every saved choice the look the app gives it, on a %s device',
    (device) => {
      mockDeviceTheme(device);
      for (const saved of combinations) expectSameLook(JSON.stringify(saved));
    },
  );

  it.each([
    null,
    '',
    '{',
    'null',
    '[]',
    '42',
    '{"theme":"sepia"}',
    '{"theme":"dark","textSize":9000}',
    '{"theme":"dark","textSize":"150","colors":"blue-yellow"}',
    '{"textSize":151,"colors":{"a":1}}',
    '{"theme":["dark"],"colors":["red-green"],"textSize":[150]}',
  ])('agrees with the app about %j', (raw) => {
    mockDeviceTheme('light');
    expectSameLook(raw);
  });

  it('starts with the defaults, and no error, when the storage is blocked', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('denied', 'SecurityError');
    });
    expect(runScript).not.toThrow();
    expect(look()).toMatchObject({ theme: 'light', colors: null, fontSize: '' });
  });

  it('is a file of our own, loaded before anything is drawn, after the tag it changes', () => {
    const tag = '<script src="/theme.js"></script>';
    expect(html).toContain(tag);
    expect(html.indexOf(tag)).toBeGreaterThan(html.indexOf('name="theme-color"'));
    expect(html.indexOf(tag)).toBeLessThan(html.indexOf('</head>'));
    // The CSP allows no inline script.
    expect(html).not.toMatch(/<script(?![^>]*\bsrc=)/);
  });

  it('writes nothing', () => {
    runScript();
    expect(localStorage.length).toBe(0);
  });
});
