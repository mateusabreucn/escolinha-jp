import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { Dialog } from './dialog';

function renderDialog(dismissible?: boolean) {
  const onClose = vi.fn();
  render(
    <Dialog title="Detalhes" onClose={onClose} dismissible={dismissible}>
      <p>Conteúdo</p>
    </Dialog>,
  );
  return { onClose, backdrop: screen.getByRole('dialog').parentElement! };
}

describe('Dialog', () => {
  it('has no close button and ignores outside clicks by default', async () => {
    const { onClose, backdrop } = renderDialog();
    expect(screen.queryByRole('button', { name: 'Fechar' })).not.toBeInTheDocument();
    await userEvent.click(backdrop);
    expect(onClose).not.toHaveBeenCalled();
  });

  it('when dismissible, closes with a 44 px "Fechar" button that stays on screen', async () => {
    const { onClose } = renderDialog(true);
    const close = screen.getByRole('button', { name: 'Fechar' });
    expect(close).toHaveClass('size-11');
    expect(close.parentElement).toHaveClass('sticky');
    await userEvent.click(close);
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('when dismissible, closes on an outside click only', async () => {
    const { onClose, backdrop } = renderDialog(true);
    await userEvent.click(screen.getByText('Conteúdo'));
    expect(onClose).not.toHaveBeenCalled();
    await userEvent.click(backdrop);
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('does not close when a press that started inside is released outside', async () => {
    const user = userEvent.setup();
    const { onClose, backdrop } = renderDialog(true);
    await user.pointer([
      { keys: '[MouseLeft>]', target: screen.getByText('Conteúdo') },
      { target: backdrop },
      { keys: '[/MouseLeft]' },
    ]);
    expect(onClose).not.toHaveBeenCalled();
  });
});
