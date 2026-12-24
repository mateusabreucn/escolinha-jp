import { applyPreferences, reloadPreferences } from './preferences';

/** Back to a new device: nothing saved and nothing applied. */
export function resetPreferences() {
  localStorage.clear();
  const root = document.documentElement;
  delete root.dataset.theme;
  delete root.dataset.colors;
  delete root.dataset.largeText;
  root.removeAttribute('style');
  document.querySelector('meta[name="theme-color"]')?.remove();
  const meta = document.createElement('meta');
  meta.name = 'theme-color';
  document.head.append(meta);
  applyPreferences(reloadPreferences());
}

/** A device that prefers `initial` and can change its mind. jsdom has no `matchMedia`. */
export function mockDeviceTheme(initial: 'light' | 'dark') {
  let dark = initial === 'dark';
  const listeners = new Set<() => void>();
  window.matchMedia = ((query: string) => ({
    media: query,
    get matches() {
      return query.includes('prefers-color-scheme: dark') && dark;
    },
    addEventListener: (_: string, listener: () => void) => listeners.add(listener),
    removeEventListener: (_: string, listener: () => void) => listeners.delete(listener),
  })) as unknown as typeof window.matchMedia;
  return {
    change(theme: 'light' | 'dark') {
      dark = theme === 'dark';
      for (const listener of listeners) listener();
    },
  };
}
