import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { AppShell } from './app-shell';

function renderShell() {
  return render(
    <MemoryRouter>
      <AppShell>
        <p>conteúdo</p>
      </AppShell>
    </MemoryRouter>,
  );
}

describe('AppShell', () => {
  it('renders the brand name and the page content', () => {
    renderShell();
    expect(screen.getByText('Escolinha JP')).toBeInTheDocument();
    expect(screen.getByText('conteúdo')).toBeInTheDocument();
  });

  it('links "Início" to "/" in both navigations', () => {
    renderShell();
    const links = screen.getAllByRole('link', { name: 'Início' });
    expect(links).toHaveLength(2);
    for (const link of links) expect(link).toHaveAttribute('href', '/');
  });

  it('keeps touch targets at least 44px tall (min-h-11)', () => {
    renderShell();
    for (const link of screen.getAllByRole('link', { name: 'Início' })) {
      expect(link).toHaveClass('min-h-11');
    }
  });
});
