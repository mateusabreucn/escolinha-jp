import { BROWSER_BAR_COLORS } from '@escolinha/design-tokens/panel-colors';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_PREFERENCES,
  PREFERENCES_KEY,
  TEXT_SIZES,
  applyPreferences,
  getPreferences,
  parsePreferences,
  reloadPreferences,
  setPreferences,
  startPreferences,
  subscribeToPreferences,
} from './preferences';
import { mockDeviceTheme, resetPreferences } from './test-device';

const root = document.documentElement;
const barColor = () => document.querySelector('meta[name="theme-color"]')?.getAttribute('content');

beforeEach(resetPreferences);
afterEach(() => {
  vi.restoreAllMocks();
  Reflect.deleteProperty(window, 'matchMedia');
  resetPreferences();
});

describe('parsePreferences', () => {
  it('starts with no theme chosen, at 100%, with the standard colours', () => {
    expect(DEFAULT_PREFERENCES).toEqual({ theme: null, textSize: 100, colors: 'standard' });
    expect(parsePreferences(null)).toEqual(DEFAULT_PREFERENCES);
  });

  it('reads the "system" an earlier version saved as no choice yet, and keeps the rest', () => {
    const saved = { theme: 'system', textSize: 125, colors: 'red-green' };
    expect(parsePreferences(JSON.stringify(saved))).toEqual({ ...saved, theme: null });
  });

  it('reads back what was saved', () => {
    const saved = { theme: 'dark', textSize: 125, colors: 'red-green' };
    expect(parsePreferences(JSON.stringify(saved))).toEqual(saved);
  });

  it.each(['', '{', 'null', '[]', '"dark"', '42', 'undefined'])(
    'falls back to the defaults for the corrupted value %j',
    (raw) => {
      expect(parsePreferences(raw)).toEqual(DEFAULT_PREFERENCES);
    },
  );

  it('keeps the good fields when another one makes no sense', () => {
    expect(parsePreferences('{"theme":"dark","textSize":9000,"colors":{"a":1}}')).toEqual({
      ...DEFAULT_PREFERENCES,
      theme: 'dark',
    });
    expect(parsePreferences('{"theme":"sepia","textSize":"150","colors":"blue-yellow"}')).toEqual({
      ...DEFAULT_PREFERENCES,
      colors: 'blue-yellow',
    });
  });

  it('offers text from 90% to 150%, with 100% among the steps', () => {
    expect(TEXT_SIZES[0]).toBe(90);
    expect(TEXT_SIZES.at(-1)).toBe(150);
    expect(TEXT_SIZES).toContain(100);
    expect([...TEXT_SIZES].sort((a, b) => a - b)).toEqual([...TEXT_SIZES]);
  });
});

describe('the saved preferences', () => {
  it('writes nothing until something is chosen', () => {
    startPreferences();
    expect(getPreferences()).toEqual(DEFAULT_PREFERENCES);
    expect(localStorage.length).toBe(0);
  });

  it('saves a choice on the device and applies it at once', () => {
    setPreferences({ theme: 'dark' });
    setPreferences({ textSize: 125 });
    expect(JSON.parse(localStorage.getItem(PREFERENCES_KEY)!)).toEqual({
      theme: 'dark',
      textSize: 125,
      colors: 'standard',
    });
    expect(root.dataset.theme).toBe('dark');
    expect(root.style.fontSize).toBe('125%');
  });

  it('tells the subscribers, once per change, until they leave', () => {
    const seen = vi.fn();
    const leave = subscribeToPreferences(seen);
    setPreferences({ colors: 'blue-yellow' });
    expect(seen).toHaveBeenCalledTimes(1);
    leave();
    setPreferences({ colors: 'standard' });
    expect(seen).toHaveBeenCalledTimes(1);
  });

  it('keeps working for the visit when the storage is blocked', () => {
    const refuse = () => {
      throw new DOMException('denied', 'SecurityError');
    };
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(refuse);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(refuse);
    const stop = startPreferences();
    expect(getPreferences()).toEqual(DEFAULT_PREFERENCES);
    expect(() => setPreferences({ theme: 'dark' })).not.toThrow();
    expect(getPreferences().theme).toBe('dark');
    expect(root.dataset.theme).toBe('dark');
    stop();
  });

  it('follows a change made in another tab', () => {
    const stop = startPreferences();
    const newValue = JSON.stringify({ theme: 'dark', textSize: 110, colors: 'standard' });
    localStorage.setItem(PREFERENCES_KEY, newValue);
    window.dispatchEvent(new StorageEvent('storage', { key: PREFERENCES_KEY, newValue }));
    expect(getPreferences()).toEqual({ theme: 'dark', textSize: 110, colors: 'standard' });
    expect(root.dataset.theme).toBe('dark');

    window.dispatchEvent(new StorageEvent('storage', { key: 'something-else', newValue: '{}' }));
    expect(getPreferences().theme).toBe('dark');

    // The other tab cleared the site data.
    localStorage.clear();
    window.dispatchEvent(new StorageEvent('storage', { key: null, newValue: null }));
    expect(getPreferences()).toEqual(DEFAULT_PREFERENCES);
    expect(root.dataset.theme).toBe('light');
    stop();
  });
});

describe('applyPreferences', () => {
  it('sets the theme, its form controls and the browser bar', () => {
    applyPreferences({ ...DEFAULT_PREFERENCES, theme: 'dark' });
    expect(root.dataset.theme).toBe('dark');
    expect(barColor()).toBe(BROWSER_BAR_COLORS.dark);
    applyPreferences(DEFAULT_PREFERENCES);
    expect(root.dataset.theme).toBe('light');
    expect(barColor()).toBe(BROWSER_BAR_COLORS.light);
  });

  it('leaves no trace of the defaults: no text size, no colour option', () => {
    applyPreferences({ theme: 'light', textSize: 150, colors: 'red-green' });
    expect(root.style.fontSize).toBe('150%');
    expect(root.dataset.colors).toBe('red-green');
    expect(root).toHaveAttribute('data-large-text');
    applyPreferences(DEFAULT_PREFERENCES);
    expect(root.style.fontSize).toBe('');
    expect(root).not.toHaveAttribute('data-colors');
    expect(root).not.toHaveAttribute('data-large-text');
  });

  it('flags a large text from 125% on, for the layouts that need another shape', () => {
    const flagged = TEXT_SIZES.filter((textSize) => {
      applyPreferences({ ...DEFAULT_PREFERENCES, textSize });
      return 'largeText' in root.dataset;
    });
    expect(flagged).toEqual([125, 150]);
  });

  it.each([
    ['nothing was saved', null],
    ['an earlier version saved "system"', '{"theme":"system","textSize":100,"colors":"standard"}'],
  ])('follows the device until a theme is chosen, when %s', (_, raw) => {
    const device = mockDeviceTheme('dark');
    if (raw !== null) localStorage.setItem(PREFERENCES_KEY, raw);
    reloadPreferences();
    const stop = startPreferences();
    expect(root.dataset.theme).toBe('dark');
    device.change('light');
    expect(root.dataset.theme).toBe('light');
    device.change('dark');
    expect(root.dataset.theme).toBe('dark');

    // Another preference is not a choice of theme.
    setPreferences({ textSize: 110 });
    device.change('light');
    expect(root.dataset.theme).toBe('light');

    setPreferences({ theme: 'light' });
    device.change('dark');
    expect(root.dataset.theme).toBe('light');
    stop();
  });
});
