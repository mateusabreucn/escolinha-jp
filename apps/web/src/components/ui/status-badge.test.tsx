import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { StatusBadge } from './status-badge';

describe('StatusBadge', () => {
  it('always shows its text, never colour alone', () => {
    render(<StatusBadge status="inactive">Inativo</StatusBadge>);
    expect(screen.getByText('Inativo')).toBeInTheDocument();
  });

  it('is an outline for active', () => {
    render(<StatusBadge status="active">Ativo</StatusBadge>);
    expect(screen.getByText('Ativo')).toHaveClass('border-success', 'text-success');
    expect(screen.getByText('Ativo')).not.toHaveClass('bg-muted');
  });

  it('is a muted fill for inactive and invited', () => {
    render(
      <>
        <StatusBadge status="inactive">Inativo</StatusBadge>
        <StatusBadge status="invited">Convidado</StatusBadge>
      </>,
    );
    for (const name of ['Inativo', 'Convidado']) {
      expect(screen.getByText(name)).toHaveClass('bg-muted', 'text-muted-foreground');
    }
  });

  it('does not shrink or wrap inside a row', () => {
    render(<StatusBadge status="active">Ativo</StatusBadge>);
    expect(screen.getByText('Ativo')).toHaveClass('shrink-0', 'whitespace-nowrap');
  });

  it('has an accent fill for attention, a primary outline for info and a danger outline', () => {
    render(
      <>
        <StatusBadge status="attention">Pendente</StatusBadge>
        <StatusBadge status="info">Em análise</StatusBadge>
        <StatusBadge status="danger">Recusada</StatusBadge>
      </>,
    );
    expect(screen.getByText('Pendente')).toHaveClass('bg-accent', 'text-accent-foreground');
    expect(screen.getByText('Em análise')).toHaveClass('border-primary', 'text-primary');
    expect(screen.getByText('Recusada')).toHaveClass('border-danger', 'text-danger');
  });
});
