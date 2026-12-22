import { client } from '@escolinha/api-client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it } from 'vitest';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { adminUser, errorBody, mockSession } from '@/test/api-mocks';
import { server } from '@/test/msw-server';
import { routes } from '@/router';
import { installUnauthorizedHandler } from './unauthorized-handler';

let uninstall: (() => void) | undefined;
afterEach(() => uninstall?.());

function setup(path: string) {
  const queryClient = new QueryClient();
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  uninstall = installUnauthorizedHandler({ router });
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { queryClient, router };
}

const unauthorized = () =>
  HttpResponse.json(errorBody('unauthorized', 'Entre para continuar.'), { status: 401 });

describe('installUnauthorizedHandler', () => {
  it('sends the user to /entrar, remembering the page, when any API call answers 401', async () => {
    mockSession(adminUser);
    server.use(http.get('*/api/auth/sessions', unauthorized));
    const { router, queryClient } = setup('/usuarios?q=ana');
    queryClient.setQueryData(['cached'], 'dados');

    await client.get({ url: '/api/auth/sessions' });

    await expect.poll(() => router.state.location.pathname).toBe('/entrar');
    expect(router.state.location.search).toBe('?voltar=%2Fusuarios%3Fq%3Dana');
    await expect.poll(() => queryClient.getQueryData(['cached'])).toBeUndefined();
  });

  it('does not redirect when the login itself answers 401 (wrong password)', async () => {
    server.use(http.post('*/api/auth/login', unauthorized));
    const { router } = setup('/entrar');
    await client.post({ url: '/api/auth/login', body: { email: 'a@b.c', password: 'x' } });
    expect(router.state.location.pathname).toBe('/entrar');
    expect(router.state.location.search).toBe('');
  });

  it('does not redirect when the password change answers 401 (wrong current password)', async () => {
    mockSession(adminUser);
    server.use(
      http.post('*/api/auth/password/change', () =>
        HttpResponse.json(errorBody('invalid_credentials', 'E-mail ou senha incorretos.'), {
          status: 401,
        }),
      ),
    );
    const { router } = setup('/minha-conta');
    await client.post({ url: '/api/auth/password/change', body: {} });
    expect(router.state.location.pathname).toBe('/minha-conta');
    expect(router.state.location.search).toBe('');
  });

  it.each(['/entrar', '/esqueci-a-senha', '/convite', '/redefinir-senha'])(
    'does not redirect from the public page %s',
    async (path) => {
      server.use(http.get('*/api/auth/sessions', unauthorized));
      const { router } = setup(path);
      await client.get({ url: '/api/auth/sessions' });
      expect(router.state.location.pathname).toBe(path);
      expect(router.state.location.search).toBe('');
    },
  );

  it('leaves non-401 errors alone', async () => {
    server.use(
      http.get('*/api/auth/sessions', () =>
        HttpResponse.json(errorBody('forbidden', 'Sem permissão.'), { status: 403 }),
      ),
    );
    const { router } = setup('/usuarios');
    await client.get({ url: '/api/auth/sessions' });
    expect(router.state.location.pathname).toBe('/usuarios');
  });

  it('stops handling after it is uninstalled', async () => {
    server.use(http.get('*/api/auth/sessions', unauthorized));
    const { router } = setup('/usuarios');
    uninstall?.();
    await client.get({ url: '/api/auth/sessions' });
    expect(router.state.location.pathname).toBe('/usuarios');
  });
});
