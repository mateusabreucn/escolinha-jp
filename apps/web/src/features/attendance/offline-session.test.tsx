import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { adminUser, coachUser, mockNoSession, mockSession } from '@/test/api-mocks';
import { server } from '@/test/msw-server';
import { renderRoutes } from '@/test/render-routes';
import { readCachedUser } from './offline-db';
import { ANA, ROLL_CALL_PATH, goOffline, mockRollCall, useDeviceClock } from './test-fixtures';

useDeviceClock();

/** Opens the roll call online, then loses the signal and marks Ana and Davi. */
async function leaveTwoMarksPending() {
  mockRollCall();
  renderRoutes(ROLL_CALL_PATH);
  const user = userEvent.setup();
  const ana = await screen.findByRole('listitem', { name: 'Ana Lima' });
  goOffline();
  await user.click(within(ana).getByRole('button', { name: 'Presente' }));
  const davi = screen.getByRole('listitem', { name: 'Davi Rocha' });
  await user.click(within(davi).getByRole('button', { name: 'Falta' }));
  await screen.findByText('Sem internet: as marcações ficam guardadas neste aparelho');
  await waitFor(() => expect(within(davi).getByText('pendente')).toBeVisible());
  cleanup();
  server.resetHandlers();
}

describe('the pending banner', () => {
  it('shows on every screen while marks wait, linking to the roll call', async () => {
    await leaveTwoMarksPending();
    goOffline();
    mockSession(coachUser);
    server.use(http.get('*/api/auth/me', () => HttpResponse.json(coachUser)));

    renderRoutes('/semana');

    const banner = await screen.findByRole('link', { name: '2 marcações aguardando internet' });
    expect(banner).toHaveAttribute('href', ROLL_CALL_PATH);
  });

  it('is not shown, and nothing is sent, for another user on the same phone', async () => {
    await leaveTwoMarksPending();
    const sent: unknown[] = [];
    mockSession(adminUser);
    server.use(
      http.put('*/api/attendance/sessions/:id/records', async ({ request }) => {
        sent.push(await request.json());
        return HttpResponse.json({ applied: [], stale: [], rejected: [] });
      }),
    );

    renderRoutes('/semana');

    expect(await screen.findByRole('heading', { name: 'Minha semana' })).toBeVisible();
    expect(screen.queryByText(/aguardando internet/)).not.toBeInTheDocument();
    expect(sent).toHaveLength(0);
  });

  it('sends the queue when the same user signs in again', async () => {
    await leaveTwoMarksPending();
    const { batches } = mockRollCall();

    renderRoutes('/semana');

    await waitFor(() => expect(batches.flat().map((mark) => mark.athleteId)).toContain(ANA));
    await waitFor(() => expect(screen.queryByText(/aguardando internet/)).not.toBeInTheDocument());
  });
});

describe('signing out with pending marks', () => {
  it('asks for confirmation and keeps the marks', async () => {
    await leaveTwoMarksPending();
    goOffline();
    server.use(http.get('*/api/auth/me', () => HttpResponse.json(coachUser)));
    let loggedOut = 0;
    server.use(
      http.post('*/api/auth/logout', () => {
        loggedOut += 1;
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const { router } = renderRoutes('/semana');
    const user = userEvent.setup();
    await screen.findByText('2 marcações aguardando internet');

    await user.click(screen.getByRole('button', { name: 'Sair' }));
    const dialog = await screen.findByRole('alertdialog', {
      name: 'Sair com marcações pendentes?',
    });
    expect(dialog).toHaveTextContent(
      '2 marcações ainda não foram enviadas e ficarão guardadas neste aparelho até você entrar de novo.',
    );
    await user.click(within(dialog).getByRole('button', { name: 'Cancelar' }));
    expect(loggedOut).toBe(0);

    await user.click(screen.getByRole('button', { name: 'Sair' }));
    await user.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', {
        name: 'Sair mesmo assim',
      }),
    );
    await waitFor(() => expect(router.state.location.pathname).toBe('/entrar'));
    expect(loggedOut).toBe(1);

    // Back as the same user: the marks are still there.
    cleanup();
    goOffline();
    server.use(http.get('*/api/auth/me', () => HttpResponse.json(coachUser)));
    renderRoutes('/semana');
    expect(await screen.findByText('2 marcações aguardando internet')).toBeVisible();
  });

  it('signs out at once when nothing is pending', async () => {
    mockSession(coachUser);
    server.use(http.post('*/api/auth/logout', () => new HttpResponse(null, { status: 204 })));
    const { router } = renderRoutes('/semana');

    await userEvent.setup().click(await screen.findByRole('button', { name: 'Sair' }));

    await waitFor(() => expect(router.state.location.pathname).toBe('/entrar'));
  });

  it('forgets the cached user, so the roll call no longer opens offline', async () => {
    mockRollCall();
    server.use(http.post('*/api/auth/logout', () => new HttpResponse(null, { status: 204 })));
    const { router } = renderRoutes(ROLL_CALL_PATH);
    await screen.findByRole('listitem', { name: 'Ana Lima' });
    await userEvent.setup().click(screen.getByRole('button', { name: 'Sair' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/entrar'));

    cleanup();
    goOffline();
    renderRoutes(ROLL_CALL_PATH);

    expect(await screen.findByText(/Não foi possível verificar sua sessão/)).toBeVisible();
    expect(screen.queryByRole('listitem', { name: 'Ana Lima' })).not.toBeInTheDocument();
  });
});

describe('the cached user', () => {
  it('is never used on a 401: the roll call sends to /entrar', async () => {
    mockRollCall();
    renderRoutes(ROLL_CALL_PATH);
    await screen.findByRole('listitem', { name: 'Ana Lima' });
    cleanup();

    mockNoSession();
    const { router } = renderRoutes(ROLL_CALL_PATH);

    await waitFor(() => expect(router.state.location.pathname).toBe('/entrar'));
  });

  it('is used only on the roll call: other screens still need the network', async () => {
    mockRollCall();
    renderRoutes(ROLL_CALL_PATH);
    await screen.findByRole('listitem', { name: 'Ana Lima' });
    cleanup();

    goOffline();
    renderRoutes('/semana');

    expect(await screen.findByText(/Não foi possível verificar sua sessão/)).toBeVisible();
  });
});

describe('the cached user after the API answered for someone else', () => {
  async function openAsCoachThenLeave() {
    mockRollCall();
    renderRoutes(ROLL_CALL_PATH);
    await screen.findByRole('listitem', { name: 'Ana Lima' });
    cleanup();
    server.resetHandlers();
  }

  it('no longer opens the roll call once another user is confirmed signed in', async () => {
    await openAsCoachThenLeave();
    // The coach's session ended without "Sair"; someone else signed in on this phone.
    mockSession(adminUser);
    renderRoutes('/semana');
    await screen.findByRole('heading', { name: 'Minha semana' });
    await waitFor(async () => expect(await readCachedUser()).toBeUndefined());
    cleanup();

    goOffline();
    renderRoutes(ROLL_CALL_PATH);

    expect(await screen.findByText(/Não foi possível verificar sua sessão/)).toBeVisible();
    expect(screen.queryByRole('listitem', { name: 'Ana Lima' })).not.toBeInTheDocument();
  });

  it('no longer opens the roll call after the API answered 401', async () => {
    await openAsCoachThenLeave();
    mockNoSession();
    const { router } = renderRoutes('/semana');
    await waitFor(() => expect(router.state.location.pathname).toBe('/entrar'));
    await waitFor(async () => expect(await readCachedUser()).toBeUndefined());
    cleanup();

    goOffline();
    renderRoutes(ROLL_CALL_PATH);

    expect(await screen.findByText(/Não foi possível verificar sua sessão/)).toBeVisible();
  });

  it('keeps the coach marks for the coach after another user signed in', async () => {
    await leaveTwoMarksPending();
    mockSession(adminUser);
    renderRoutes('/semana');
    await screen.findByRole('heading', { name: 'Minha semana' });
    await waitFor(async () => expect(await readCachedUser()).toBeUndefined());
    cleanup();
    server.resetHandlers();

    goOffline();
    server.use(http.get('*/api/auth/me', () => HttpResponse.json(coachUser)));
    renderRoutes('/semana');

    expect(await screen.findByText('2 marcações aguardando internet')).toBeVisible();
  });
});
