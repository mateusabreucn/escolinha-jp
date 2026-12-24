import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { adminUser, mockNoSession, mockSession } from '@/test/api-mocks';
import { anyGreeting } from '@/test/greeting';
import { renderRoutes } from '@/test/render-routes';

describe('routes', () => {
  it('renders the home page at "/" for a logged-in user', async () => {
    mockSession(adminUser);
    renderRoutes('/');
    expect(await screen.findByRole('heading', { level: 1, name: anyGreeting })).toBeInTheDocument();
  });

  it.each([
    ['/entrar', 'Entrar'],
    ['/esqueci-a-senha', 'Esqueci minha senha'],
    ['/convite#token=x', 'Criar senha'],
    ['/redefinir-senha#token=x', 'Redefinir senha'],
  ])('renders the public page %s without the navigation', async (path, heading) => {
    mockNoSession();
    renderRoutes(path);
    expect(await screen.findByRole('heading', { name: heading })).toBeInTheDocument();
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
  });
});
