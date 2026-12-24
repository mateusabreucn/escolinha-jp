import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { adminUser, coachUser, errorBody, mockSession } from '@/test/api-mocks';
import { deferred } from '@/test/deferred';
import { server } from '@/test/msw-server';
import { inToasts, renderRoutes } from '@/test/render-routes';

const CURRENT = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const OTHER = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

interface SessionFixture {
  id: string;
  createdAt: string;
  lastUsedAt: string | null;
  ip: string | null;
  userAgent: string | null;
  current: boolean;
}

const sessions: SessionFixture[] = [
  {
    id: CURRENT,
    createdAt: '2026-05-01T12:00:00.000Z',
    lastUsedAt: '2026-05-10T12:00:00.000Z',
    ip: '203.0.113.9',
    userAgent:
      'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Mobile Safari/537.36',
    current: true,
  },
  {
    id: OTHER,
    createdAt: '2026-05-02T12:00:00.000Z',
    lastUsedAt: null,
    ip: null,
    userAgent: null,
    current: false,
  },
];

/** `hold` delays the answer of both DELETE routes until it resolves. */
function mockSessions(list = sessions, hold: Promise<void> = Promise.resolve()) {
  const calls: { method: string; url: URL }[] = [];
  let current = list;
  server.use(
    http.get('*/api/auth/sessions', ({ request }) => {
      calls.push({ method: 'GET', url: new URL(request.url) });
      return HttpResponse.json({ sessions: current });
    }),
    http.delete('*/api/auth/sessions/:id', async ({ request, params }) => {
      await hold;
      calls.push({ method: 'DELETE', url: new URL(request.url) });
      current = current.filter((s) => s.id !== params.id);
      return new HttpResponse(null, { status: 204 });
    }),
    http.delete('*/api/auth/sessions', async ({ request }) => {
      await hold;
      calls.push({ method: 'DELETE', url: new URL(request.url) });
      current = current.filter((s) => s.current);
      return new HttpResponse(null, { status: 204 });
    }),
  );
  return calls;
}

describe('/minha-conta', () => {
  it('shows name and email as read-only text, for any signed-in user', async () => {
    mockSession(coachUser);
    mockSessions();
    renderRoutes('/minha-conta');
    expect(await screen.findByRole('heading', { name: 'Minha conta' })).toBeVisible();
    expect(screen.getByText('Caio Treinador', { selector: 'dd' })).toBeVisible();
    expect(screen.getByText('caio@example.com')).toBeVisible();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
  });

  it('gives its four sections one look: a title each, on the page, with no box around some', async () => {
    mockSession(adminUser);
    mockSessions();
    renderRoutes('/minha-conta');
    for (const name of [
      'Seus dados',
      'Alterar senha',
      'Agenda no Google',
      'Onde você está conectado',
    ]) {
      const section = await screen.findByRole('region', { name });
      expect(within(section).getByRole('heading', { level: 2, name })).toHaveClass(
        'text-lg',
        'font-semibold',
      );
      expect(section).toHaveClass('flex', 'flex-col', 'gap-3');
      expect(section.closest('[data-slot="card"]')).toBeNull();
      expect(section.querySelector('[data-slot="card"]')).toBeNull();
    }
  });

  it('lists sessions with device, IP and last use, and marks the current one', async () => {
    mockSession(adminUser);
    mockSessions();
    renderRoutes('/minha-conta');
    const current = await screen.findByRole('row', { name: /Chrome em Android/ });
    expect(within(current).getByText('Este dispositivo')).toBeVisible();
    expect(within(current).getByText('203.0.113.9')).toBeVisible();
    expect(within(current).getByText('10/05/2026 09:00')).toBeVisible();
    expect(within(current).queryByRole('button', { name: /Encerrar/ })).not.toBeInTheDocument();

    const other = screen.getByRole('row', { name: /Dispositivo desconhecido/ });
    expect(within(other).queryByText('Este dispositivo')).not.toBeInTheDocument();
    expect(within(other).getAllByText('Não informado').length).toBeGreaterThan(0);
  });

  it('names the device and its last use on each end-session button', async () => {
    mockSession(adminUser);
    mockSessions([
      sessions[0]!,
      {
        ...sessions[1]!,
        lastUsedAt: '2026-11-24T14:27:00.000Z',
        userAgent:
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36',
      },
    ]);
    renderRoutes('/minha-conta');
    expect(
      await screen.findByRole('button', {
        name: 'Encerrar sessão: Chrome em Windows, último uso 24/11/2026 11:27',
      }),
    ).toBeVisible();
  });

  it('ends one session with DELETE for that id and removes it from the list', async () => {
    mockSession(adminUser);
    const calls = mockSessions();
    renderRoutes('/minha-conta');
    const other = await screen.findByRole('row', { name: /Dispositivo desconhecido/ });
    await userEvent.click(within(other).getByRole('button', { name: /Encerrar/ }));
    await waitFor(() =>
      expect(calls.some((c) => c.method === 'DELETE' && c.url.pathname.endsWith(`/${OTHER}`))).toBe(
        true,
      ),
    );
    await waitFor(() =>
      expect(screen.queryByRole('row', { name: /Dispositivo desconhecido/ })).toBeNull(),
    );
    expect(screen.getByRole('row', { name: /Chrome em Android/ })).toBeVisible();
    expect(await inToasts().findByRole('status')).toHaveTextContent('Sessão encerrada.');
  });

  it('says so when a session cannot be ended', async () => {
    mockSession(adminUser);
    mockSessions();
    server.use(
      http.delete('*/api/auth/sessions/:id', () =>
        HttpResponse.json(errorBody('internal', 'x'), { status: 500 }),
      ),
    );
    renderRoutes('/minha-conta');
    const other = await screen.findByRole('row', { name: /Dispositivo desconhecido/ });
    await userEvent.click(within(other).getByRole('button', { name: /Encerrar/ }));
    expect(await inToasts().findByRole('alert')).toHaveTextContent(
      'Não foi possível encerrar a sessão. Tente novamente.',
    );
  });

  it('ends all other sessions with DELETE /auth/sessions and keeps the current one', async () => {
    mockSession(adminUser);
    const calls = mockSessions();
    renderRoutes('/minha-conta');
    await screen.findByRole('row', { name: /Dispositivo desconhecido/ });
    await userEvent.click(
      screen.getByRole('button', { name: 'Sair de todos os outros dispositivos' }),
    );
    await waitFor(() =>
      expect(
        calls.some((c) => c.method === 'DELETE' && c.url.pathname === '/api/auth/sessions'),
      ).toBe(true),
    );
    await waitFor(() =>
      expect(screen.queryByRole('row', { name: /Dispositivo desconhecido/ })).toBeNull(),
    );
    expect(screen.getByRole('row', { name: /Chrome em Android/ })).toBeVisible();
    expect(
      screen.getByRole('button', { name: 'Sair de todos os outros dispositivos' }),
    ).toBeDisabled();
    expect(await inToasts().findByRole('status')).toHaveTextContent(
      'Os outros dispositivos foram desconectados.',
    );
  });

  it('shows an error state with a retry when the sessions do not load', async () => {
    mockSession(adminUser);
    server.use(
      http.get('*/api/auth/sessions', () =>
        HttpResponse.json(errorBody('internal_error', 'Erro.'), { status: 500 }),
      ),
    );
    renderRoutes('/minha-conta');
    expect(await screen.findByText('Não foi possível carregar suas sessões.')).toBeVisible();
    mockSessions();
    await userEvent.click(screen.getByRole('button', { name: 'Tentar novamente' }));
    expect(await screen.findByRole('row', { name: /Chrome em Android/ })).toBeVisible();
  });
});

describe('/minha-conta: leaving the page while a session is ended', () => {
  it.each([
    ['one session', /Encerrar/, 'row'],
    ['the other sessions', /Sair de todos os outros dispositivos/, 'page'],
  ])('does not list again what ended while the page was left (%s)', async (_name, button, from) => {
    mockSession(adminUser);
    const answer = deferred();
    mockSessions(sessions, answer.promise);
    const user = userEvent.setup();
    const { router, queryClient } = renderRoutes('/minha-conta');
    // Cached data stays fresh, so only the refresh after the write can replace it.
    queryClient.setDefaultOptions({ queries: { retry: false, staleTime: Infinity } });
    const other = await screen.findByRole('row', { name: /Dispositivo desconhecido/ });
    await user.click(
      within(from === 'row' ? other : document.body).getByRole('button', { name: button }),
    );
    await router.navigate('/');
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Minha conta' })).toBeNull());
    answer.release();
    await waitFor(() => expect(queryClient.isMutating()).toBe(0));
    await router.navigate('/minha-conta');

    // The cached list shows first, then the refetch replaces it.
    expect(await screen.findByRole('row', { name: /Chrome em Android/ })).toBeVisible();
    await waitFor(() =>
      expect(screen.queryByRole('row', { name: /Dispositivo desconhecido/ })).toBeNull(),
    );
  });
});
