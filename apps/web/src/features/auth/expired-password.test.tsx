import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it } from 'vitest';
import { readCachedUser, writeCachedUser } from '@/features/attendance/offline-db';
import { adminUser, errorBody, mockNoSession, mockSession } from '@/test/api-mocks';
import { anyGreeting } from '@/test/greeting';
import { server } from '@/test/msw-server';
import { inToasts, renderRoutes } from '@/test/render-routes';

const EXPIRED_TEXT = 'Sua senha expirou. Crie uma nova senha para continuar.';
const EXPIRED = { ...adminUser, passwordExpired: true };
const CURRENT = { ...adminUser, passwordExpired: false };

function mockHealth() {
  server.use(
    http.get('*/api/health', () => HttpResponse.json({ status: 'ok', db: 'ok', version: 'x' })),
  );
}

/** Every request the screens make, as `METHOD /path`. */
function recordRequests() {
  const requests: string[] = [];
  server.events.on('request:start', ({ request }) => {
    requests.push(`${request.method} ${new URL(request.url).pathname}`);
  });
  return requests;
}
afterEach(() => server.events.removeAllListeners());

async function changeIt() {
  await userEvent.type(screen.getByLabelText('Senha atual'), 'Antiga#123');
  await userEvent.type(screen.getByLabelText('Nova senha'), 'Segredo#123');
  await userEvent.type(screen.getByLabelText('Confirmar nova senha'), 'Segredo#123');
  await userEvent.click(screen.getByRole('button', { name: 'Salvar nova senha' }));
}

/** The change succeeds and, from then on, `/auth/me` says the password is current. */
function mockSuccessfulChange() {
  server.use(
    http.post('*/api/auth/password/change', () => {
      mockSession(CURRENT);
      return HttpResponse.json({ passwordExpiresAt: '2027-12-22T15:00:00.000Z' });
    }),
  );
}

describe('an expired password', () => {
  it.each([
    '/',
    '/atletas/123?aba=dados',
    '/minha-conta',
    '/chamada/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    '/nao-existe',
  ])('sends %s to the screen where changing it is all there is', async (path) => {
    mockSession(EXPIRED);
    const requests = recordRequests();
    const { router } = renderRoutes(path);

    expect(await screen.findByText(EXPIRED_TEXT)).toBeVisible();
    expect(router.state.location.pathname).toBe('/senha-expirada');
    expect(screen.getByRole('heading', { level: 1, name: 'Senha expirada' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Sair' })).toBeVisible();
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
    expect(requests).toEqual(['GET /api/auth/me']);
  });

  it('comes back to the screen from another page and from the back button', async () => {
    mockSession(EXPIRED);
    const { router } = renderRoutes('/');
    await screen.findByText(EXPIRED_TEXT);
    await router.navigate('/atletas');
    await waitFor(() => expect(router.state.location.pathname).toBe('/senha-expirada'));
    await router.navigate(-1);
    await waitFor(() => expect(router.state.location.pathname).toBe('/senha-expirada'));
    expect(screen.getByText(EXPIRED_TEXT)).toBeVisible();
  });

  it('goes home after the change, without logging in again or stale data', async () => {
    mockSession(EXPIRED);
    mockHealth();
    mockSuccessfulChange();
    const { router, queryClient } = renderRoutes('/atletas');
    await screen.findByText(EXPIRED_TEXT);
    queryClient.setQueryData(['left-over'], 'from before');
    await changeIt();

    expect(await screen.findByRole('heading', { level: 1, name: anyGreeting })).toBeVisible();
    expect(router.state.location.pathname).toBe('/');
    expect(await inToasts().findByRole('status')).toHaveTextContent('Senha alterada.');
    expect(queryClient.getQueryData(['left-over'])).toBeUndefined();
    expect(screen.queryByText(EXPIRED_TEXT)).not.toBeInTheDocument();
  });

  it('shows a wrong current password under its field and stays', async () => {
    mockSession(EXPIRED);
    server.use(
      http.post('*/api/auth/password/change', () =>
        HttpResponse.json(errorBody('invalid_credentials', 'E-mail ou senha incorretos.'), {
          status: 401,
        }),
      ),
    );
    const { router } = renderRoutes('/');
    await screen.findByText(EXPIRED_TEXT);
    await changeIt();
    expect(await screen.findByText('Senha atual incorreta.')).toBeVisible();
    expect(router.state.location.pathname).toBe('/senha-expirada');
  });

  it('logs out from the screen', async () => {
    mockSession(EXPIRED);
    let loggedOut = false;
    server.use(
      http.post('*/api/auth/logout', () => {
        loggedOut = true;
        mockNoSession();
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const { router } = renderRoutes('/');
    await userEvent.click(await screen.findByRole('button', { name: 'Sair' }));
    expect(await screen.findByRole('heading', { name: 'Entrar' })).toBeVisible();
    expect(loggedOut).toBe(true);
    expect(router.state.location.pathname).toBe('/entrar');
    expect(router.state.location.search).toBe('');
  });

  it('forgets the user remembered on the phone for the offline roll call', async () => {
    await writeCachedUser({
      ...adminUser,
      derivedRoles: [],
      actingFor: [],
      coachId: null,
      coachedAthleteCount: 0,
    });
    mockSession(EXPIRED);
    renderRoutes('/');
    await screen.findByText(EXPIRED_TEXT);
    await waitFor(async () => expect(await readCachedUser()).toBeUndefined());
  });
});

describe('a 403 password_expired in the middle of a session', () => {
  it('opens the same screen, and does not loop', async () => {
    mockSession(CURRENT);
    const requests = recordRequests();
    server.use(
      http.get('*/api/auth/sessions', () =>
        HttpResponse.json(errorBody('password_expired', 'Sua senha expirou.'), { status: 403 }),
      ),
    );
    const { router } = renderRoutes('/minha-conta');

    expect(await screen.findByText(EXPIRED_TEXT)).toBeVisible();
    expect(router.state.location.pathname).toBe('/senha-expirada');
    const seen = requests.length;
    await router.navigate('/');
    await waitFor(() => expect(router.state.location.pathname).toBe('/senha-expirada'));
    expect(requests).toHaveLength(seen);
  });

  it('leaves another 403 to the screen that asked', async () => {
    mockSession(CURRENT);
    server.use(
      http.get('*/api/auth/sessions', () =>
        HttpResponse.json(errorBody('forbidden', 'Sem permissão.'), { status: 403 }),
      ),
    );
    const { router } = renderRoutes('/minha-conta');
    expect(await screen.findByText('Não foi possível carregar suas sessões.')).toBeVisible();
    expect(router.state.location.pathname).toBe('/minha-conta');
  });
});

describe('/senha-expirada', () => {
  it('goes home when the password has not expired', async () => {
    mockSession(CURRENT);
    mockHealth();
    const { router } = renderRoutes('/senha-expirada');
    expect(await screen.findByRole('heading', { level: 1, name: anyGreeting })).toBeVisible();
    expect(router.state.location.pathname).toBe('/');
  });

  it('asks a visitor to log in, with no page to return to', async () => {
    mockNoSession();
    const { router } = renderRoutes('/senha-expirada');
    expect(await screen.findByRole('heading', { name: 'Entrar' })).toBeVisible();
    expect(router.state.location.search).toBe('');
  });
});
