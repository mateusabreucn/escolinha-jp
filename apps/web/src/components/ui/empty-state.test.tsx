import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Inbox } from 'lucide-react';
import { describe, expect, it, vi } from 'vitest';
import { Button } from './button';
import { EmptyState, ListEmptyState, emptyVariant } from './empty-state';

describe('emptyVariant', () => {
  it('is null while the list has items, filtered or not', () => {
    expect(emptyVariant(3, false)).toBeNull();
    expect(emptyVariant(3, true)).toBeNull();
  });

  it('is "empty" when nothing exists and no filter is active', () => {
    expect(emptyVariant(0, false)).toBe('empty');
  });

  it('is "no-results" when a filter is active and nothing matches', () => {
    expect(emptyVariant(0, true)).toBe('no-results');
  });
});

describe('EmptyState', () => {
  it('shows the title, the description and the action', () => {
    render(
      <EmptyState
        icon={Inbox}
        title="Nenhum usuário ainda."
        description="Convide a primeira pessoa."
        action={<Button>Novo usuário</Button>}
      />,
    );
    expect(screen.getByText('Nenhum usuário ainda.')).toBeInTheDocument();
    expect(screen.getByText('Convide a primeira pessoa.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Novo usuário' })).toBeInTheDocument();
  });

  it('hides the icon from assistive tech and is not a live region', () => {
    const { container } = render(<EmptyState icon={Inbox} title="Nada aqui." />);
    expect(container.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('uses a 48 px muted circle and a 40ch description, with no gradient', () => {
    const { container } = render(<EmptyState icon={Inbox} title="Nada." description="Texto." />);
    const circle = container.querySelector('svg')?.parentElement;
    expect(circle).toHaveClass('size-12', 'rounded-full', 'bg-muted');
    expect(screen.getByText('Texto.')).toHaveClass('max-w-[40ch]', 'text-muted-foreground');
    expect(container.innerHTML).not.toContain('gradient');
  });
});

describe('ListEmptyState', () => {
  const base = { icon: Inbox, title: 'Nenhum usuário ainda.', onClearFilters: vi.fn() };

  it('shows the empty variant with its action when no filter is active', () => {
    render(
      <ListEmptyState {...base} hasActiveFilters={false} action={<Button>Novo usuário</Button>} />,
    );
    expect(screen.getByText('Nenhum usuário ainda.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Novo usuário' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Limpar filtros' })).not.toBeInTheDocument();
  });

  it('omits the action when the caller has none (no permission)', () => {
    render(<ListEmptyState {...base} hasActiveFilters={false} />);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('shows the no-results variant and resets the filters', async () => {
    const onClearFilters = vi.fn();
    render(
      <ListEmptyState
        {...base}
        onClearFilters={onClearFilters}
        hasActiveFilters
        action={<Button>Novo usuário</Button>}
      />,
    );
    expect(screen.getByText('Nenhum resultado para os filtros aplicados.')).toBeInTheDocument();
    expect(screen.queryByText('Nenhum usuário ainda.')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Novo usuário' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Limpar filtros' }));
    expect(onClearFilters).toHaveBeenCalledOnce();
  });
});
