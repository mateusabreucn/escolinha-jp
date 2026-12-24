import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PREFERENCES_KEY, reloadPreferences, startPreferences } from './preferences';
import { mockDeviceTheme, resetPreferences } from './test-device';
import { ThemeToggle } from './theme-toggle';

const root = document.documentElement;
const toDark = () => screen.getByRole('button', { name: 'Usar tema escuro' });
const toLight = () => screen.getByRole('button', { name: 'Usar tema claro' });
const saved = () =>
  (JSON.parse(localStorage.getItem(PREFERENCES_KEY) ?? 'null') as { theme?: unknown } | null)
    ?.theme;

let stop = () => {};

/** The panel as it opens with `raw` in the storage, on a device in this theme. */
function open(device: 'light' | 'dark', raw?: object) {
  const mocked = mockDeviceTheme(device);
  if (raw) localStorage.setItem(PREFERENCES_KEY, JSON.stringify(raw));
  reloadPreferences();
  stop = startPreferences();
  render(<ThemeToggle />);
  return { user: userEvent.setup(), device: mocked };
}

beforeEach(resetPreferences);
afterEach(() => {
  stop();
  Reflect.deleteProperty(window, 'matchMedia');
  resetPreferences();
});

describe('ThemeToggle', () => {
  it('goes to dark and back with one click each, saying what the next click does', async () => {
    const { user } = open('light');
    await user.click(toDark());
    expect(root.dataset.theme).toBe('dark');
    expect(saved()).toBe('dark');
    await user.click(toLight());
    expect(root.dataset.theme).toBe('light');
    expect(saved()).toBe('light');
    expect(screen.getAllByRole('button')).toHaveLength(1);
  });

  it('follows the device until the first click, which saves the other theme', async () => {
    const { user, device } = open('dark');
    expect(toLight()).toBeInTheDocument();
    expect(localStorage.length).toBe(0);
    act(() => device.change('light'));
    expect(toDark()).toBeInTheDocument();
    act(() => device.change('dark'));

    await user.click(toLight());
    expect(saved()).toBe('light');
    act(() => device.change('light'));
    act(() => device.change('dark'));
    expect(root.dataset.theme).toBe('light');
    expect(toDark()).toBeInTheDocument();
  });

  it.each(['light', 'dark'] as const)(
    'opens in the saved theme, %s, on a device in the other',
    (theme) => {
      open(theme === 'light' ? 'dark' : 'light', { theme, textSize: 100, colors: 'standard' });
      expect(root.dataset.theme).toBe(theme);
      expect(theme === 'light' ? toDark() : toLight()).toBeInTheDocument();
    },
  );

  it('takes the "system" of an earlier version as no choice, and keeps the other preferences', async () => {
    const { user } = open('dark', { theme: 'system', textSize: 125, colors: 'red-green' });
    expect(root.dataset.theme).toBe('dark');
    await user.click(toLight());
    expect(JSON.parse(localStorage.getItem(PREFERENCES_KEY)!)).toEqual({
      theme: 'light',
      textSize: 125,
      colors: 'red-green',
    });
  });

  it('is an icon with our tooltip, works with the keyboard and can be touched', async () => {
    const { user } = open('light');
    expect(toDark()).toHaveClass('min-h-11', 'min-w-11');
    expect(toDark()).toHaveTextContent('');
    expect(toDark()).not.toHaveAttribute('title');
    await user.tab();
    expect(toDark()).toHaveFocus();
    expect(screen.getByRole('tooltip')).toHaveTextContent('Usar tema escuro');
    await user.keyboard('{Enter}');
    expect(root.dataset.theme).toBe('dark');
    expect(toLight()).toHaveFocus();
  });
});
