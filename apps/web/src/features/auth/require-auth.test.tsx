import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { adminUser, errorBody, mockNoSession, mockSession } from '@/test/api-mocks';
import { anyGreeting } from '@/test/greeting';
import { server } from '@/test/msw-server';
import { renderRoutes } from '@/test/render-routes';

function mockHealth() {
  server.use(
    http.get('*/api/health', () => HttpResponse.json({ status: 'ok', db: 'ok', version: 'x' })),
  );
}

describe('RequireAuth', () => {
  it('shows the protected page when there is a session', async () => {
    mockSession(adminUser);
    mockHealth();
    renderRoutes('/');
    expect(await screen.findByRole('heading', { level: 1, name: anyGreeting })).toBeInTheDocument();
  });

  it('shows a loading state while the session is being checked', () => {
    server.use(http.get('*/api/auth/me', () => new Promise(() => {})));
    renderRoutes('/');
    expect(screen.getByRole('status')).toHaveTextContent('Carregando…');
  });

  it('sends a visitor without a session to /entrar, remembering the requested page', async () => {
    mockNoSession();
    const { router } = renderRoutes('/usuarios?q=ana');
    expect(await screen.findByRole('heading', { name: 'Entrar' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/entrar');
    expect(router.state.location.search).toBe('?voltar=%2Fusuarios%3Fq%3Dana');
  });

  it('shows an error with a retry when the session check fails for another reason', async () => {
    server.use(
      http.get('*/api/auth/me', () =>
        HttpResponse.json(errorBody('internal_error', 'Erro interno.'), { status: 500 }),
      ),
    );
    renderRoutes('/');
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Não foi possível verificar sua sessão.',
    );

    mockSession(adminUser);
    mockHealth();
    await userEvent.click(screen.getByRole('button', { name: 'Tentar novamente' }));
    expect(await screen.findByRole('heading', { level: 1, name: anyGreeting })).toBeInTheDocument();
  });

  it('shows a not-found page for an unknown path once logged in', async () => {
    mockSession(adminUser);
    renderRoutes('/nao-existe');
    expect(await screen.findByRole('heading', { name: 'Página não encontrada' })).toBeVisible();
  });
});
