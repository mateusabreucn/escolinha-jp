import { client, getApiAuthMeQueryKey } from '@escolinha/api-client';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { chooseSignOut } from '@/test/account-menu';
import { adminUser, errorBody, mockNoSession, mockSession } from '@/test/api-mocks';
import { anyGreeting } from '@/test/greeting';
import { server } from '@/test/msw-server';
import { renderRoutes } from '@/test/render-routes';
import { installUnauthorizedHandler } from './unauthorized-handler';

let uninstall: (() => void) | undefined;
afterEach(() => uninstall?.());

beforeEach(() => {
  server.use(
    http.get('*/api/health', () => HttpResponse.json({ status: 'ok', db: 'ok', version: 'x' })),
  );
});

const unauthorized = () =>
  HttpResponse.json(errorBody('unauthorized', 'Entre para continuar.'), { status: 401 });

const settle = () => new Promise((resolve) => setTimeout(resolve, 100));

/** `/me` answers with the user until `endSession()` is called, then 401. */
function mockEndableSession() {
  let active = true;
  server.use(
    http.get('*/api/auth/me', () => (active ? HttpResponse.json(adminUser) : unauthorized())),
  );
  return () => {
    active = false;
  };
}

describe('LoginPage with an existing session', () => {
  it('goes to "/" when the session is valid', async () => {
    mockSession(adminUser);
    const { router } = renderRoutes('/entrar');
    expect(await screen.findByRole('heading', { level: 1, name: anyGreeting })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/');
  });

  it('goes to the safe ?voltar page when the session is valid', async () => {
    mockSession(adminUser);
    const { router } = renderRoutes('/entrar?voltar=%2Frota');
    await screen.findByRole('heading', { name: 'Página não encontrada' });
    expect(router.state.location.pathname).toBe('/rota');
  });

  it('ignores an unsafe ?voltar and goes to "/"', async () => {
    mockSession(adminUser);
    const { router } = renderRoutes('/entrar?voltar=%2F%2Fevil.example');
    await screen.findByRole('heading', { level: 1, name: anyGreeting });
    expect(router.state.location.pathname).toBe('/');
  });

  it('shows "Carregando…" and no form while the session is being checked', async () => {
    server.use(http.get('*/api/auth/me', () => new Promise(() => {})));
    renderRoutes('/entrar');
    expect(await screen.findByText('Carregando…')).toBeInTheDocument();
    expect(screen.queryByLabelText('E-mail')).not.toBeInTheDocument();
  });

  it('shows the form without a session', async () => {
    mockNoSession();
    const { router } = renderRoutes('/entrar');
    expect(await screen.findByLabelText('E-mail')).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/entrar');
  });

  it('shows the form when the session check fails on the network', async () => {
    server.use(http.get('*/api/auth/me', () => HttpResponse.error()));
    renderRoutes('/entrar');
    expect(await screen.findByLabelText('E-mail')).toBeInTheDocument();
  });

  it('decides from the API, not from stale cached data', async () => {
    mockNoSession();
    const { router, queryClient } = renderRoutes('/entrar');
    queryClient.setQueryData(getApiAuthMeQueryKey(), adminUser);
    expect(await screen.findByLabelText('E-mail')).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/entrar');
  });
});

describe('LoginPage after the session ends', () => {
  it('shows the form after "Sair", without bouncing back to "/"', async () => {
    const endSession = mockEndableSession();
    server.use(
      http.post('*/api/auth/logout', () => {
        endSession();
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const { router } = renderRoutes('/');
    await chooseSignOut(userEvent);
    expect(await screen.findByLabelText('E-mail')).toBeInTheDocument();
    await settle();
    expect(router.state.location.pathname).toBe('/entrar');
    expect(screen.getByLabelText('E-mail')).toBeInTheDocument();
  });

  it('shows the form and keeps ?voltar= after a 401 on a protected page', async () => {
    const endSession = mockEndableSession();
    server.use(
      http.get('*/api/auth/sessions', () => {
        endSession();
        return unauthorized();
      }),
    );
    const { router } = renderRoutes('/relatorios?q=ana');
    uninstall = installUnauthorizedHandler({ router });
    await screen.findByRole('heading', { name: 'Página não encontrada' });
    await client.get({ url: '/api/auth/sessions' });
    expect(await screen.findByLabelText('E-mail')).toBeInTheDocument();
    await settle();
    expect(router.state.location.pathname).toBe('/entrar');
    expect(router.state.location.search).toBe('?voltar=%2Frelatorios%3Fq%3Dana');
  });
});
