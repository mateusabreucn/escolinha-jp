import {
  BROWSER_BAR_COLORS,
  COLOR_OPTIONS,
  type ColorOption,
  type Theme,
} from '@escolinha/design-tokens/panel-colors';
import { useSyncExternalStore } from 'react';

/** What the person chose in "Acessibilidade", kept on this device whoever signs in. */
export const PREFERENCES_KEY = 'escolinha-jp:preferences';

export const THEME_CHOICES = ['light', 'dark', 'system'] as const;
export type ThemeChoice = (typeof THEME_CHOICES)[number];

/** Percentages of the browser's own text size. Everything is in `rem`, so the interface follows. */
export const TEXT_SIZES = [90, 100, 110, 125, 150] as const;
export type TextSize = (typeof TEXT_SIZES)[number];

/**
 * Media queries do not see the text size, so the few layouts that need another shape for a large
 * text ask here, or for `data-large-text` in CSS (the `as-table` and `cut-cells` variants).
 */
export const isLargeText = (textSize: TextSize) => textSize > 110;

export interface Preferences {
  theme: ThemeChoice;
  textSize: TextSize;
  colors: ColorOption;
}

export const DEFAULT_PREFERENCES: Preferences = {
  theme: 'light',
  textSize: 100,
  colors: 'standard',
};

function oneOf<T>(options: readonly T[], value: unknown, fallback: T): T {
  return options.includes(value as T) ? (value as T) : fallback;
}

type Saved = Partial<Record<keyof Preferences, unknown>> | null;

function parseJson(raw: string | null): Saved {
  try {
    return JSON.parse(raw ?? 'null') as Saved;
  } catch {
    return null;
  }
}

/** The storage can hold anything: each field that makes no sense goes back to its default. */
export function parsePreferences(raw: string | null): Preferences {
  const saved = parseJson(raw);
  return {
    theme: oneOf(THEME_CHOICES, saved?.theme, DEFAULT_PREFERENCES.theme),
    textSize: oneOf(TEXT_SIZES, saved?.textSize, DEFAULT_PREFERENCES.textSize),
    colors: oneOf(COLOR_OPTIONS, saved?.colors, DEFAULT_PREFERENCES.colors),
  };
}

function readSaved(): Preferences {
  try {
    return parsePreferences(localStorage.getItem(PREFERENCES_KEY));
  } catch {
    return DEFAULT_PREFERENCES;
  }
}

const DARK_DEVICE = '(prefers-color-scheme: dark)';

// jsdom, where the unit tests run, has no `matchMedia`.
const darkDevice = () =>
  typeof window.matchMedia === 'function' ? window.matchMedia(DARK_DEVICE) : null;

function themeOf(choice: ThemeChoice): Theme {
  if (choice !== 'system') return choice;
  return darkDevice()?.matches ? 'dark' : 'light';
}

/**
 * Puts the preferences on the page. `public/theme.js` does the same before the first paint: a
 * change here goes there too (`theme-script.test.ts` compares them).
 */
export function applyPreferences({ theme, textSize, colors }: Preferences) {
  const root = document.documentElement;
  const nextTheme = themeOf(theme);
  const recolours =
    root.dataset.theme !== nextTheme || (root.dataset.colors ?? 'standard') !== colors;
  // Every element with a colour transition would fade on its own time: the change is one cut.
  if (recolours) root.dataset.recolouring = '';

  root.dataset.theme = nextTheme;
  if (colors === 'standard') delete root.dataset.colors;
  else root.dataset.colors = colors;
  root.style.fontSize = textSize === 100 ? '' : `${textSize}%`;
  root.toggleAttribute('data-large-text', isLargeText(textSize));
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute('content', BROWSER_BAR_COLORS[nextTheme]);

  if (recolours) {
    // Reading a style makes the new colours count before the transitions are back.
    void getComputedStyle(root).color;
    delete root.dataset.recolouring;
  }
}

let current = readSaved();
const listeners = new Set<() => void>();

function change(next: Preferences) {
  current = next;
  applyPreferences(next);
  for (const listener of listeners) listener();
}

export function getPreferences(): Preferences {
  return current;
}

export function setPreferences(patch: Partial<Preferences>) {
  const next = { ...current, ...patch };
  try {
    localStorage.setItem(PREFERENCES_KEY, JSON.stringify(next));
  } catch {
    // Storage is blocked or full: the choice lasts until the page is closed.
  }
  change(next);
}

export function subscribeToPreferences(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Reads the storage again, for another tab that wrote to it. */
export function reloadPreferences(): Preferences {
  change(readSaved());
  return current;
}

/** Applies the preferences and keeps them in step with the other tabs and the device's theme. */
export function startPreferences(): () => void {
  applyPreferences(current);
  const onStorage = (event: StorageEvent) => {
    // `null` is a `clear()`: everything the site had is gone.
    if (event.key === PREFERENCES_KEY || event.key === null) reloadPreferences();
  };
  const onDevice = () => {
    if (current.theme === 'system') applyPreferences(current);
  };
  const device = darkDevice();
  window.addEventListener('storage', onStorage);
  device?.addEventListener('change', onDevice);
  return () => {
    window.removeEventListener('storage', onStorage);
    device?.removeEventListener('change', onDevice);
  };
}

export function usePreferences(): Preferences {
  return useSyncExternalStore(subscribeToPreferences, getPreferences);
}
