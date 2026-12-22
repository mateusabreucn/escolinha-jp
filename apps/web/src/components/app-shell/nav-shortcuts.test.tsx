import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { navItems } from './nav-items';
import { NavShortcuts } from './nav-shortcuts';

describe('menu descriptions', () => {
  it('has one short line for every entry but the home', () => {
    for (const item of navItems.filter(({ to }) => to !== '/')) {
      expect(item.description, item.label).toMatch(/^[^\n]{10,60}\.$/);
    }
  });
});

describe('NavShortcuts', () => {
  it('says to contact the administration when no area is accessible', () => {
    render(<NavShortcuts items={[]} />);
    expect(screen.getByText('Nenhuma área disponível')).toBeVisible();
    expect(screen.getByText('Fale com a administração para liberar o seu acesso.')).toBeVisible();
    expect(screen.queryByRole('link')).toBeNull();
  });
});
