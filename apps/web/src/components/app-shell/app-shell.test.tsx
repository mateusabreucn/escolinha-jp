import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { AppShell } from './app-shell';

function renderShell() {
  return renderShellAt('/');
}

function renderShellAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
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

  it('shows the shield mark in the header', () => {
    const { container } = renderShell();
    const mark = container.querySelector('header img');
    expect(mark).toHaveAttribute('src', '/brand/shield-mark.png');
    expect(mark).toHaveAttribute('width', '28');
    expect(mark).toHaveAttribute('height', '28');
    expect(mark).toHaveAttribute('alt', '');
  });

  it('marks the active sidebar link with the accent background', () => {
    renderShell();
    const [sideLink] = screen.getAllByRole('link', { name: 'Início' });
    expect(sideLink).toHaveClass('bg-accent', 'text-accent-foreground');
    expect(sideLink).toHaveAttribute('aria-current', 'page');
  });

  it('marks the active bottom link with weight and the yellow bar', () => {
    renderShell();
    const bottomLink = screen.getAllByRole('link', { name: 'Início' })[1];
    expect(bottomLink).toHaveClass('font-semibold', 'text-primary', 'before:bg-accent');
    expect(bottomLink).toHaveAttribute('aria-current', 'page');
  });

  it('leaves inactive links without the active styles', () => {
    renderShellAt('/entrar');
    for (const link of screen.getAllByRole('link', { name: 'Início' })) {
      expect(link).not.toHaveClass('bg-accent');
      expect(link).not.toHaveClass('font-semibold');
      expect(link).not.toHaveAttribute('aria-current');
      expect(link).toHaveClass('text-muted-foreground');
    }
  });
});
