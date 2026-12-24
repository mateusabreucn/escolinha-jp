import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Pencil } from 'lucide-react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { RowAction } from './data-list';
import { Dialog } from './dialog';
import { Tooltip, TooltipProvider } from './tooltip';

function Actions() {
  return (
    <TooltipProvider>
      <button type="button">antes</button>
      <RowAction label="Editar" ariaLabel="Editar Maria" icon={Pencil} />
      <RowAction label="Papéis" ariaLabel="Papéis de Maria" icon={Pencil} />
    </TooltipProvider>
  );
}

const tooltip = () => screen.queryByRole('tooltip');
const button = (name: string) => screen.getByRole('button', { name });

describe('Tooltip', () => {
  it('opens at once on keyboard focus and closes on Escape', async () => {
    const user = userEvent.setup();
    render(<Actions />);
    await user.tab();
    expect(tooltip()).not.toBeInTheDocument();
    await user.tab();
    expect(button('Editar Maria')).toHaveFocus();
    expect(tooltip()).toHaveTextContent('Editar');
    await user.keyboard('{Escape}');
    expect(tooltip()).not.toBeInTheDocument();
    expect(button('Editar Maria')).toHaveFocus();
  });

  it('keeps the accessible name of an icon button and never uses the native title', async () => {
    const user = userEvent.setup();
    render(<Actions />);
    await user.tab();
    await user.tab();
    expect(button('Editar Maria')).toHaveAttribute('aria-label', 'Editar Maria');
    expect(document.querySelector('[title]')).toBeNull();
  });

  it('waits a moment on hover, then shows the neighbour with no wait', () => {
    vi.useFakeTimers();
    try {
      render(<Actions />);
      fireEvent.pointerMove(button('Editar Maria'), { pointerType: 'mouse' });
      act(() => {
        vi.advanceTimersByTime(100);
      });
      expect(tooltip()).not.toBeInTheDocument();
      act(() => {
        vi.advanceTimersByTime(500);
      });
      expect(tooltip()).toHaveTextContent('Editar');

      fireEvent.pointerLeave(button('Editar Maria'), { pointerType: 'mouse' });
      // The first move only shows that the pointer is not on its way to the open tooltip.
      fireEvent.pointerMove(button('Papéis de Maria'), { pointerType: 'mouse', clientX: 300 });
      fireEvent.pointerMove(button('Papéis de Maria'), { pointerType: 'mouse', clientX: 300 });
      act(() => {
        vi.advanceTimersByTime(1);
      });
      expect(tooltip()).toHaveTextContent('Papéis');
    } finally {
      vi.useRealTimers();
    }
  });

  it('never opens on touch, not even when a dialog gives the focus back', async () => {
    function Screen() {
      const [open, setOpen] = useState(false);
      return (
        <TooltipProvider>
          <RowAction label="Editar" icon={Pencil} onClick={() => setOpen(true)} />
          {open && (
            <Dialog title="Editar" onClose={() => setOpen(false)}>
              <button type="button" onClick={() => setOpen(false)}>
                Fechar
              </button>
            </Dialog>
          )}
        </TooltipProvider>
      );
    }
    const user = userEvent.setup();
    render(<Screen />);
    await user.pointer({ keys: '[TouchA]', target: button('Editar') });
    expect(tooltip()).not.toBeInTheDocument();
    await user.pointer({ keys: '[TouchA]', target: button('Fechar') });
    expect(button('Editar')).toHaveFocus();
    expect(tooltip()).not.toBeInTheDocument();
  });

  it('closes on Escape without closing the dialog it is in', async () => {
    const onClose = vi.fn();
    const user = userEvent.setup();
    render(
      <Dialog title="Imagens" onClose={onClose}>
        <button type="button">Adicionar</button>
        <Tooltip label="Remover imagem">
          <button type="button">x</button>
        </Tooltip>
      </Dialog>,
    );
    await user.tab();
    expect(tooltip()).toHaveTextContent('Remover imagem');
    await user.keyboard('{Escape}');
    expect(tooltip()).not.toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
  });
});
