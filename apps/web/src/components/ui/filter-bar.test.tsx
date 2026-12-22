import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { FilterBar, FilterField } from './filter-bar';
import { Input } from './input';
import { Select } from './select';

function Bar(props: Partial<React.ComponentProps<typeof FilterBar>>) {
  return (
    <FilterBar
      search={
        <FilterField label="Buscar por nome" id="bar-search">
          <Input id="bar-search" type="search" value="" onChange={() => undefined} />
        </FilterField>
      }
      activeCount={0}
      onClear={() => undefined}
      {...props}
    >
      <FilterField label="Papel" id="bar-role">
        <Select id="bar-role" value="" onChange={() => undefined}>
          <option value="">Todos</option>
        </Select>
      </FilterField>
    </FilterBar>
  );
}

describe('FilterBar', () => {
  it('is a form named "Filtros" by default and keeps labels above the fields', () => {
    render(<Bar />);
    expect(screen.getByRole('form', { name: 'Filtros' })).toBeInTheDocument();
    expect(screen.getByLabelText('Buscar por nome')).toBeInTheDocument();
    expect(screen.getByLabelText('Papel')).toBeInTheDocument();
  });

  it('takes another accessible name for the form', () => {
    render(<Bar label="Busca e filtros" />);
    expect(screen.getByRole('form', { name: 'Busca e filtros' })).toBeInTheDocument();
  });

  it('shows "Limpar filtros" only while a filter is active, and runs the reset', async () => {
    const onClear = vi.fn();
    const { rerender } = render(<Bar onClear={onClear} />);
    expect(screen.queryByRole('button', { name: 'Limpar filtros' })).not.toBeInTheDocument();

    rerender(<Bar activeCount={1} onClear={onClear} />);
    await userEvent.click(screen.getByRole('button', { name: 'Limpar filtros' }));
    expect(onClear).toHaveBeenCalledTimes(1);
  });

  it('shows "Limpar filtros" when only the search is active', () => {
    render(<Bar searchActive />);
    expect(screen.getByRole('button', { name: 'Limpar filtros' })).toBeInTheDocument();
  });

  it('hides "Limpar filtros" on request, for the empty state that offers its own', () => {
    render(<Bar activeCount={2} hideClear />);
    expect(screen.queryByRole('button', { name: 'Limpar filtros' })).not.toBeInTheDocument();
  });

  it('has a "Filtros" disclosure for the small width that shows the active count', () => {
    render(<Bar activeCount={2} />);
    const toggle = screen.getByRole('button', { name: /^Filtros/ });
    expect(toggle).toHaveTextContent('2');
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
  });

  it('opens and closes the disclosure with the keyboard', async () => {
    render(<Bar />);
    const toggle = screen.getByRole('button', { name: /^Filtros/ });
    toggle.focus();
    await userEvent.keyboard('{Enter}');
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await userEvent.keyboard(' ');
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
  });

  it('points the disclosure at the region that holds the other filters', () => {
    render(<Bar />);
    const toggle = screen.getByRole('button', { name: /^Filtros/ });
    const region = document.getElementById(toggle.getAttribute('aria-controls') ?? '');
    expect(region).toContainElement(screen.getByLabelText('Papel'));
    expect(region).toHaveClass('hidden');
  });

  it('has no disclosure when the bar is only a search', () => {
    render(
      <FilterBar
        search={
          <FilterField label="Buscar" id="only">
            <Input id="only" value="" onChange={() => undefined} />
          </FilterField>
        }
        activeCount={0}
        onClear={() => undefined}
      />,
    );
    expect(screen.queryByRole('button', { name: /^Filtros/ })).not.toBeInTheDocument();
  });

  it('keeps the filters mounted while the disclosure is closed', () => {
    render(<Bar />);
    expect(screen.getByLabelText('Papel')).toBeInTheDocument();
  });

  it('does not submit the page', () => {
    render(<Bar activeCount={1} />);
    // `fireEvent` returns false when a handler called preventDefault.
    expect(fireEvent.submit(screen.getByRole('form', { name: 'Filtros' }))).toBe(false);
  });
});
