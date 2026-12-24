import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { Pagination } from './pagination';

describe('Pagination', () => {
  it('says the page and goes one back or forward', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Pagination page={2} pages={3} onChange={onChange} />);
    expect(screen.getByRole('navigation', { name: 'Páginas' })).toHaveTextContent('Página 2 de 3');
    await user.click(screen.getByRole('button', { name: 'Anterior' }));
    await user.click(screen.getByRole('button', { name: 'Próxima' }));
    expect(onChange.mock.calls).toEqual([[1], [3]]);
  });

  it('turns off the button that leads nowhere', () => {
    const { rerender } = render(<Pagination page={1} pages={2} onChange={() => undefined} />);
    expect(screen.getByRole('button', { name: 'Anterior' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Próxima' })).toBeEnabled();
    rerender(<Pagination page={2} pages={2} onChange={() => undefined} />);
    expect(screen.getByRole('button', { name: 'Anterior' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Próxima' })).toBeDisabled();
  });

  it.each([0, 1])('shows nothing with %i page', (pages) => {
    render(<Pagination page={1} pages={pages} onChange={() => undefined} />);
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
  });
});
