import { getApiAuthMeQueryKey } from '@escolinha/api-client';
import { act, cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { coachUser, mockNoSession } from '@/test/api-mocks';
import { server } from '@/test/msw-server';
import { renderRoutes } from '@/test/render-routes';
import {
  ANA,
  DAVI,
  NEVER_ANSWERS,
  ROLL_CALL_PATH,
  SERVER_NOW,
  goOffline,
  mockRollCall,
} from './test-fixtures';
import { REQUEST_TIMEOUT_MS } from '@/lib/request-timeout';
import { SESSION_RETRY_MS } from '@/features/auth/require-auth';
import { SYNC_INTERVAL_MS } from './use-attendance-sync';

/**
 * A phone with weak signal (M6-D6): `navigator.onLine` stays `true`, so the `online` event never
 * fires, while requests fail or hang. Timers are fake but follow real time, so Testing Library
 * still polls; each test jumps them forward on purpose.
 */
beforeEach(() => {
  vi.useFakeTimers({
    toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'],
    shouldAdvanceTime: true,
  });
  vi.setSystemTime(SERVER_NOW);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const row = (name: string) => screen.findByRole('listitem', { name });
const saveState = () => screen.getByTestId('save-state');

async function advance(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

/** Opens the roll call online, marks Ana "Presente" without signal, then "closes the app". */
async function leaveAnaPending() {
  mockRollCall();
  renderRoutes(ROLL_CALL_PATH);
  const user = userEvent.setup({ advanceTimers: (ms) => vi.advanceTimersByTime(ms) });
  const ana = await row('Ana Lima');
  goOffline();
  await user.click(within(ana).getByRole('button', { name: 'Presente' }));
  await waitFor(() => expect(within(ana).getByText('pendente')).toBeVisible());
  cleanup();
  server.resetHandlers();
  // Weak signal from here on: the phone believes it is online.
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
}

/** Reloads the roll call while every request fails, and waits for the cached copy. */
async function reloadWithFailingRequests(failure: () => Response | Promise<Response>) {
  server.use(http.all('*', failure));
  const rendered = renderRoutes(ROLL_CALL_PATH);
  const ana = await row('Ana Lima');
  await waitFor(() => expect(within(ana).getByText('pendente')).toBeVisible());
  return rendered;
}

describe('the cached user asks for the session again', () => {
  it('every 30 s, so the mark is sent without any online event', async () => {
    await leaveAnaPending();
    await reloadWithFailingRequests(() => HttpResponse.error());
    const online = vi.fn();
    window.addEventListener('online', online);

    server.resetHandlers();
    const { batches } = mockRollCall();
    await advance(SESSION_RETRY_MS);

    await waitFor(() => expect(batches.flat().map((mark) => mark.athleteId)).toEqual([ANA]));
    await waitFor(() => expect(saveState()).toHaveTextContent(/^Salvo$/));
    expect(online).not.toHaveBeenCalled();
    window.removeEventListener('online', online);
  });

  it('when the app returns to the foreground', async () => {
    await leaveAnaPending();
    await reloadWithFailingRequests(() => HttpResponse.error());

    server.resetHandlers();
    const { batches } = mockRollCall();
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
    document.dispatchEvent(new Event('visibilitychange'));

    await waitFor(() => expect(batches.flat().map((mark) => mark.athleteId)).toEqual([ANA]));
  });

  it('and goes to /entrar when the API answers 401', async () => {
    await leaveAnaPending();
    const { router } = await reloadWithFailingRequests(() => HttpResponse.error());

    server.resetHandlers();
    mockNoSession();
    await advance(SESSION_RETRY_MS);

    await waitFor(() => expect(router.state.location.pathname).toBe('/entrar'));
  });

  it('without cancelling a check that is still in flight', async () => {
    await leaveAnaPending();
    const { queryClient } = await reloadWithFailingRequests(() => HttpResponse.error());
    const checks: AbortSignal[] = [];
    server.use(
      http.get('*/api/auth/me', ({ request }) => {
        checks.push(request.signal);
        return NEVER_ANSWERS();
      }),
    );
    window.dispatchEvent(new Event('online'));
    await waitFor(() => expect(checks).toHaveLength(1));

    // TanStack Query only ever cancels a running fetch of a query that holds data, so the cache
    // gets an answer and the next trigger lands before the screen has heard of it.
    await act(async () => {
      queryClient.setQueryData(getApiAuthMeQueryKey(), coachUser);
      window.dispatchEvent(new Event('online'));
      await vi.advanceTimersByTimeAsync(100);
    });

    expect(checks).toHaveLength(1);
    expect(checks[0]?.aborted).toBe(false);
  });

  it('keeps asking while the API stays unreachable', async () => {
    await leaveAnaPending();
    await reloadWithFailingRequests(() => HttpResponse.error());
    let checks = 0;
    server.use(
      http.get('*/api/auth/me', () => {
        checks += 1;
        return HttpResponse.error();
      }),
    );

    await advance(SESSION_RETRY_MS);
    await waitFor(() => expect(checks).toBe(1));
    await advance(SESSION_RETRY_MS);
    await waitFor(() => expect(checks).toBe(2));
    expect(await row('Ana Lima')).toBeVisible();
  });
});

describe('a request that never answers', () => {
  it('ends the session check as no network: the cached roll call opens', async () => {
    await leaveAnaPending();
    let checks = 0;
    server.use(
      http.get('*/api/auth/me', () => {
        checks += 1;
        return NEVER_ANSWERS();
      }),
      http.all('*', NEVER_ANSWERS),
    );
    renderRoutes(ROLL_CALL_PATH);
    await waitFor(() => expect(checks).toBe(1));
    expect(screen.getByText('Carregando…')).toBeInTheDocument();
    expect(screen.queryByRole('listitem', { name: 'Ana Lima' })).not.toBeInTheDocument();

    await advance(REQUEST_TIMEOUT_MS);

    const ana = await row('Ana Lima');
    await waitFor(() => expect(within(ana).getByText('pendente')).toBeVisible());
    expect(saveState()).toHaveTextContent(
      'Sem internet: as marcações ficam guardadas neste aparelho',
    );
  });

  it('ends the opening as no network when the roll call was never opened', async () => {
    mockRollCall();
    let asked = false;
    server.use(
      http.post('*/api/assignments/:id/attendance', () => {
        asked = true;
        return NEVER_ANSWERS();
      }),
    );
    renderRoutes(ROLL_CALL_PATH);
    await waitFor(() => expect(asked).toBe(true));
    expect(screen.getByText('Carregando…')).toBeVisible();

    await advance(REQUEST_TIMEOUT_MS);

    expect(
      await screen.findByText(/Sem internet\. Abra a chamada com internet uma vez/),
    ).toBeVisible();
  });

  it('ends the opening as no network when only the read of the training header hangs', async () => {
    mockRollCall();
    let asked = false;
    server.use(
      http.get('*/api/assignments/:id', () => {
        asked = true;
        return NEVER_ANSWERS();
      }),
    );
    renderRoutes(ROLL_CALL_PATH);
    await waitFor(() => expect(asked).toBe(true));
    expect(screen.getByText('Carregando…')).toBeVisible();

    await advance(REQUEST_TIMEOUT_MS);

    expect(
      await screen.findByText(/Sem internet\. Abra a chamada com internet uma vez/),
    ).toBeVisible();
  });

  it('ends a hanging sync as no network, keeps the mark and sends it later', async () => {
    let hang = true;
    const { batches } = mockRollCall();
    // Falls through to the roll call mock once `hang` is false.
    server.use(
      http.put('*/api/attendance/sessions/:id/records', () => (hang ? NEVER_ANSWERS() : undefined)),
    );
    renderRoutes(ROLL_CALL_PATH);
    const user = userEvent.setup({ advanceTimers: (ms) => vi.advanceTimersByTime(ms) });
    const ana = await row('Ana Lima');
    await user.click(within(ana).getByRole('button', { name: 'Presente' }));
    expect(await screen.findByText('Salvando…')).toBeVisible();

    await advance(REQUEST_TIMEOUT_MS);
    await waitFor(() =>
      expect(saveState()).toHaveTextContent(
        'Sem internet: as marcações ficam guardadas neste aparelho',
      ),
    );
    expect(within(ana).getByText('pendente')).toBeVisible();

    hang = false;
    await advance(SYNC_INTERVAL_MS);
    await waitFor(() => expect(saveState()).toHaveTextContent(/^Salvo$/));
    expect(batches.flat().map((mark) => mark.athleteId)).toEqual([ANA]);
  });
});

describe('the sync of a confirmed user tries again', () => {
  /** Marks Ana while the server fails the batch, so the mark waits for the next round. */
  async function leaveAnaWaitingOnline() {
    let fail = true;
    const { batches } = mockRollCall({
      marks: (records) =>
        fail
          ? HttpResponse.json({}, { status: 503 })
          : HttpResponse.json({ applied: records, stale: [], rejected: [] }),
    });
    renderRoutes(ROLL_CALL_PATH);
    const user = userEvent.setup({ advanceTimers: (ms) => vi.advanceTimersByTime(ms) });
    const ana = await row('Ana Lima');
    await user.click(within(ana).getByRole('button', { name: 'Presente' }));
    await waitFor(() => expect(batches).toHaveLength(1));
    await waitFor(() => expect(saveState()).toHaveTextContent('1 pendente'));
    fail = false;
    return { batches };
  }

  it('every 30 s while marks wait', async () => {
    const { batches } = await leaveAnaWaitingOnline();

    await advance(SYNC_INTERVAL_MS);

    await waitFor(() => expect(saveState()).toHaveTextContent(/^Salvo$/));
    expect(batches).toHaveLength(2);
  });

  it('when the app returns to the foreground', async () => {
    const { batches } = await leaveAnaWaitingOnline();

    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
    document.dispatchEvent(new Event('visibilitychange'));

    await waitFor(() => expect(saveState()).toHaveTextContent(/^Salvo$/));
    expect(batches).toHaveLength(2);
  });
});

describe('a retry answered with a server error', () => {
  it('keeps the cached roll call, takes taps and sends them once the session is back', async () => {
    await leaveAnaPending();
    await reloadWithFailingRequests(() => HttpResponse.error());
    const list = screen.getByRole('list', { name: 'Atletas da chamada' });

    // A server or gateway outage: every request is answered, with a 503.
    server.resetHandlers();
    server.use(http.all('*', () => HttpResponse.json({}, { status: 503 })));
    await advance(SESSION_RETRY_MS);
    await advance(SESSION_RETRY_MS);

    // The same list stays on screen (not remounted, no flip to the session error).
    expect(screen.getByRole('list', { name: 'Atletas da chamada' })).toBe(list);
    expect(screen.queryByText(/Não foi possível verificar sua sessão/)).not.toBeInTheDocument();
    const user = userEvent.setup({ advanceTimers: (ms) => vi.advanceTimersByTime(ms) });
    const davi = await row('Davi Rocha');
    await user.click(within(davi).getByRole('button', { name: 'Falta' }));
    await waitFor(() => expect(within(davi).getByText('pendente')).toBeVisible());
    expect(screen.getByRole('list', { name: 'Atletas da chamada' })).toBe(list);

    server.resetHandlers();
    const { batches } = mockRollCall();
    await advance(SESSION_RETRY_MS);

    await waitFor(() => expect(saveState()).toHaveTextContent(/^Salvo$/));
    expect(
      batches
        .flat()
        .map((mark) => mark.athleteId)
        .sort(),
    ).toEqual([ANA, DAVI].sort());
  });
});
