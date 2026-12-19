import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Card, CardTitle } from './card';

describe('Card', () => {
  it('uses the 8 px radius, a hairline border and no shadow', () => {
    render(<Card data-testid="card">Conteúdo</Card>);
    const card = screen.getByTestId('card');
    expect(card).toHaveClass('rounded-md', 'border', 'border-border');
    expect(card).not.toHaveClass('shadow-sm', 'rounded-lg');
  });

  it('keeps a heading level for its title', () => {
    render(<CardTitle>Título</CardTitle>);
    expect(screen.getByRole('heading', { name: 'Título', level: 2 })).toBeInTheDocument();
  });
});
