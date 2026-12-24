import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AccessibilityMenu } from './accessibility-menu';
import { getPreferences, setPreferences } from './preferences';
import { mockDeviceTheme, resetPreferences } from './test-device';

const root = document.documentElement;
const trigger = () => screen.getByRole('button', { name: 'Acessibilidade' });

/** The browser's side of full screen, which jsdom does not have. */
function mockFullscreen({ enabled = true } = {}) {
  let element: Element | null = null;
  const change = (next: Element | null) => {
    element = next;
    document.dispatchEvent(new Event('fullscreenchange'));
  };
  Object.defineProperties(document, {
    fullscreenEnabled: { configurable: true, get: () => enabled },
    fullscreenElement: { configurable: true, get: () => element },
  });
  const enter = vi.fn(() => Promise.resolve(change(root)));
  const leave = vi.fn(() => Promise.resolve(change(null)));
  root.requestFullscreen = enter;
  document.exitFullscreen = leave;
  return { enter, leave, leaveWithEscape: () => act(() => change(null)) };
}

async function openMenu() {
  const user = userEvent.setup();
  render(<AccessibilityMenu />);
  await user.click(trigger());
  const menu = await screen.findByRole('dialog', { name: 'Acessibilidade' });
  return { user, menu };
}

beforeEach(resetPreferences);
afterEach(() => {
  resetPreferences();
  for (const key of ['fullscreenEnabled', 'fullscreenElement', 'exitFullscreen'] as const) {
    Reflect.deleteProperty(document, key);
  }
  Reflect.deleteProperty(root, 'requestFullscreen');
});

describe('AccessibilityMenu', () => {
  it('is one icon button with an accessible name and our tooltip', async () => {
    const user = userEvent.setup();
    render(<AccessibilityMenu />);
    expect(trigger()).toHaveAttribute('aria-haspopup', 'dialog');
    expect(trigger()).toHaveClass('min-h-11', 'min-w-11');
    expect(trigger()).toHaveTextContent('');
    expect(trigger()).not.toHaveAttribute('title');
    await user.tab();
    expect(trigger()).toHaveFocus();
    expect(screen.getByRole('tooltip')).toHaveTextContent('Acessibilidade');
  });

  it('works with the keyboard alone and gives the focus back on Escape', async () => {
    const user = userEvent.setup();
    render(<AccessibilityMenu />);
    await user.tab();
    await user.keyboard('{Enter}');
    const menu = await screen.findByRole('dialog', { name: 'Acessibilidade' });
    expect(menu).toContainElement(document.activeElement as HTMLElement);

    while (!(document.activeElement as HTMLInputElement).matches('[type="radio"]')) {
      await user.tab();
    }
    expect(document.activeElement).toBe(screen.getByRole('radio', { name: 'Claro' }));
    await user.keyboard('{ArrowRight}');
    expect(root.dataset.theme).toBe('dark');

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(trigger()).toHaveFocus();
  });

  describe('theme', () => {
    it('offers "Claro", "Escuro" and "Usar o do aparelho", starting on "Claro"', async () => {
      const { menu } = await openMenu();
      const group = within(menu).getByRole('group', { name: 'Tema' });
      expect(
        within(group)
          .getAllByRole('radio')
          .map((radio) => (radio as HTMLInputElement).labels?.[0]?.textContent),
      ).toEqual(['Claro', 'Escuro', 'Usar o do aparelho']);
      expect(within(group).getByRole('radio', { name: 'Claro' })).toBeChecked();
    });

    it('changes at once and stays open to try another', async () => {
      const device = mockDeviceTheme('dark');
      const { user, menu } = await openMenu();
      await user.click(screen.getByRole('radio', { name: 'Escuro' }));
      expect(root.dataset.theme).toBe('dark');
      device.change('light');
      expect(root.dataset.theme).toBe('dark');
      await user.click(screen.getByRole('radio', { name: 'Usar o do aparelho' }));
      expect(root.dataset.theme).toBe('light');
      expect(getPreferences().theme).toBe('system');
      expect(menu).toBeInTheDocument();
    });
  });

  describe('text size', () => {
    const value = () => screen.getByRole('status');
    const smaller = () => screen.getByRole('button', { name: 'Diminuir o texto' });
    const larger = () => screen.getByRole('button', { name: 'Aumentar o texto' });
    const reset = () => screen.getByRole('button', { name: 'Voltar ao tamanho padrão' });

    it('goes up to 150% and down to 90%, saying the current value', async () => {
      const { user } = await openMenu();
      expect(value()).toHaveTextContent('100%');
      const seen: string[] = [];
      for (let i = 0; i < 6; i++) {
        await user.click(larger());
        seen.push(value().textContent);
      }
      expect(seen).toEqual(['110%', '125%', '150%', '150%', '150%', '150%']);
      expect(root.style.fontSize).toBe('150%');
      for (let i = 0; i < 6; i++) await user.click(smaller());
      expect(value()).toHaveTextContent('90%');
      expect(root.style.fontSize).toBe('90%');
    });

    it('keeps the focus on a button that reached its end, and says it is off', async () => {
      setPreferences({ textSize: 125 });
      const { user } = await openMenu();
      expect(larger()).not.toHaveAttribute('aria-disabled', 'true');
      await user.click(larger());
      expect(larger()).toHaveFocus();
      expect(larger()).toHaveAttribute('aria-disabled', 'true');
      expect(larger()).toBeEnabled();
      expect(smaller()).not.toHaveAttribute('aria-disabled', 'true');
    });

    it('goes back to 100% in one press, which is off when there is nothing to undo', async () => {
      setPreferences({ textSize: 150 });
      const { user } = await openMenu();
      await user.click(reset());
      expect(value()).toHaveTextContent('100%');
      expect(root.style.fontSize).toBe('');
      expect(reset()).toHaveAttribute('aria-disabled', 'true');
      expect(reset()).toHaveFocus();
    });
  });

  describe('colours', () => {
    it('offers the three options by name and applies the one chosen', async () => {
      const { user, menu } = await openMenu();
      const group = within(menu).getByRole('group', { name: 'Cores' });
      expect(within(group).getByRole('radio', { name: 'Padrão' })).toBeChecked();
      await user.click(
        within(group).getByRole('radio', {
          name: 'Vermelho e verde (protanopia e deuteranopia)',
        }),
      );
      expect(root.dataset.colors).toBe('red-green');
      await user.click(within(group).getByRole('radio', { name: 'Azul e amarelo (tritanopia)' }));
      expect(root.dataset.colors).toBe('blue-yellow');
      expect(getPreferences().colors).toBe('blue-yellow');
    });
  });

  describe('full screen', () => {
    it('enters and leaves, and its label follows, Escape included', async () => {
      const screenApi = mockFullscreen();
      const { user } = await openMenu();
      await user.click(screen.getByRole('button', { name: 'Tela cheia' }));
      expect(screenApi.enter).toHaveBeenCalledTimes(1);
      const leave = await screen.findByRole('button', { name: 'Sair da tela cheia' });

      await user.click(leave);
      expect(screenApi.leave).toHaveBeenCalledTimes(1);
      await user.click(await screen.findByRole('button', { name: 'Tela cheia' }));
      await screen.findByRole('button', { name: 'Sair da tela cheia' });
      screenApi.leaveWithEscape();
      expect(screen.getByRole('button', { name: 'Tela cheia' })).toBeInTheDocument();
      expect(localStorage.length).toBe(0);
    });

    it('does nothing worse than stay as it is when the browser refuses', async () => {
      const { enter } = mockFullscreen();
      enter.mockImplementation(() => Promise.reject(new TypeError('denied')));
      const { user } = await openMenu();
      await user.click(screen.getByRole('button', { name: 'Tela cheia' }));
      expect(screen.getByRole('button', { name: 'Tela cheia' })).toBeInTheDocument();
    });

    it.each([
      ['the browser forbids it', () => mockFullscreen({ enabled: false })],
      ['the browser does not have it (iPhone)', () => undefined],
    ])('is hidden when %s', async (_, prepare) => {
      prepare();
      await openMenu();
      expect(screen.queryByRole('button', { name: /tela cheia/i })).not.toBeInTheDocument();
    });
  });
});
