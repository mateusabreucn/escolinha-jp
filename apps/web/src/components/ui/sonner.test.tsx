import { panelPairs } from '@escolinha/design-tokens/panel-pairs';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Toaster, toast } from './sonner';

function visibleToasts() {
  return document.querySelectorAll('[data-sonner-toast][data-visible="true"]');
}

beforeEach(() => {
  // Sonner removes a dismissed toast through two animation frames and a 200 ms exit.
  vi.useFakeTimers({
    toFake: [
      'setTimeout',
      'clearTimeout',
      'setInterval',
      'clearInterval',
      'requestAnimationFrame',
      'cancelAnimationFrame',
      'Date',
    ],
  });
  render(<Toaster />);
});
afterEach(() => {
  act(() => {
    toast.dismiss();
    vi.runAllTimers();
  });
  vi.useRealTimers();
});

/** In 50 ms steps: React must commit between them, as the exit is a chain of state, effect, timer. */
function advance(ms: number) {
  for (let elapsed = 0; elapsed < ms; elapsed += 50) {
    act(() => {
      vi.advanceTimersByTime(Math.min(50, ms - elapsed));
    });
  }
}

/** Sonner mounts a toast on the next tick: let it, so the timers start from a visible toast. */
function show(create: () => unknown) {
  act(() => void create());
  advance(50);
}

describe('toast', () => {
  it('shows a success message as a polite status with an icon and the text', () => {
    show(() => toast.success('Convite reenviado para Ana.'));
    const status = screen.getByRole('status');
    expect(status).toHaveTextContent('Convite reenviado para Ana.');
    expect(status.querySelector('svg')).not.toBeNull();
  });

  it('shows an error as an assertive alert', () => {
    show(() => toast.error('Não foi possível entrar agora. Tente novamente.'));
    expect(screen.getByRole('alert')).toHaveTextContent('Não foi possível entrar agora.');
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('shows an info message as a polite status', () => {
    show(() => toast.info('Salvo no aparelho.'));
    expect(screen.getByRole('status')).toHaveTextContent('Salvo no aparelho.');
  });

  it('removes a success toast after 4 s', () => {
    show(() => toast.success('Pronto.'));
    advance(3900);
    expect(screen.getByRole('status')).toBeInTheDocument();
    advance(600);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('keeps an error toast for 8 s', () => {
    show(() => toast.error('Falhou.'));
    advance(7900);
    expect(screen.getByRole('alert')).toBeInTheDocument();
    advance(600);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('pauses the timer while the pointer is over the toasts', () => {
    show(() => toast.success('Pronto.'));
    const card = screen.getByRole('status');
    fireEvent.mouseEnter(card);
    advance(10_000);
    expect(screen.getByRole('status')).toBeInTheDocument();
    fireEvent.mouseLeave(card);
    advance(4600);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('pauses the timer while keyboard focus is inside the toasts', () => {
    show(() => toast.success('Pronto.'));
    const close = screen.getByRole('button', { name: 'Fechar' });
    act(() => close.focus());
    advance(10_000);
    expect(screen.getByRole('status')).toBeInTheDocument();
    act(() => close.blur());
    advance(4600);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('closes from the close button, which has a pointer cursor', () => {
    show(() => toast.success('Pronto.'));
    const close = screen.getByRole('button', { name: 'Fechar' });
    expect(close).toHaveClass('cursor-pointer');
    fireEvent.click(close);
    advance(600);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('shows at most 3 toasts, the oldest stack out', () => {
    show(() => {
      toast.success('Um.');
      toast.success('Dois.');
      toast.success('Três.');
      toast.success('Quatro.');
    });
    expect(visibleToasts()).toHaveLength(3);
  });

  it('is a floating 8 px card on tokens, bottom-right', () => {
    show(() => toast.success('Pronto.'));
    const card = screen.getByRole('status');
    expect(card).toHaveClass(
      'rounded-md',
      'shadow-md',
      'surface-raised',
      'text-foreground',
      'border-border',
    );
    expect(screen.getByRole('list')).toHaveAttribute('data-y-position', 'bottom');
    expect(screen.getByRole('list')).toHaveAttribute('data-x-position', 'right');
  });

  it('does not move focus when a toast appears', () => {
    const before = document.activeElement;
    show(() => toast.error('Falhou.'));
    expect(document.activeElement).toBe(before);
  });

  it('uses the token pairs the contrast test checks', () => {
    const names = panelPairs.map((pair) => pair.name);
    expect(names).toEqual(
      expect.arrayContaining([
        'toast-text',
        'toast-success-icon',
        'toast-error-icon',
        'toast-info-icon',
        'toast-close',
        'toast-close-hover',
      ]),
    );
  });
});

describe('Toaster offset', () => {
  it('lifts the toasts above the tab bar only through the page flag, 16 px from the bottom otherwise', () => {
    show(() => toast.success('Salvo.'));
    const region = document.querySelector('[data-sonner-toaster]') as HTMLElement;
    expect(region.style.getPropertyValue('--mobile-offset-bottom')).toBe(
      'var(--toast-bottom-mobile, 16px)',
    );
    expect(region.style.getPropertyValue('--offset-bottom')).toBe('var(--toast-bottom, 24px)');
  });
});
