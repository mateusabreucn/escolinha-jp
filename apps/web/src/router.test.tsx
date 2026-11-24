import { screen } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { adminUser, mockNoSession, mockSession } from '@/test/api-mocks';
import { server } from '@/test/msw-server';
import { renderRoutes } from '@/test/render-routes';

describe('routes', () => {
  it('renders the home page with the API status at "/" for a logged-in user', async () => {
    mockSession(adminUser);
    server.use(
      http.get('*/api/health', () => HttpResponse.json({ status: 'ok', db: 'ok', version: 'x' })),
    );
    renderRoutes('/');
    expect(await screen.findByRole('heading', { name: 'Início' })).toBeInTheDocument();
    expect(await screen.findByText('API: OK')).toBeInTheDocument();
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
