import type { CurrentUser } from '@escolinha/api-client';
import { onlineManager } from '@tanstack/react-query';
import { act, cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { IDBFactory } from 'fake-indexeddb';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { queryAccountButton } from '@/test/account-menu';
import { installUnauthorizedHandler } from '@/features/auth/unauthorized-handler';
import { REQUEST_TIMEOUT_MS } from '@/lib/request-timeout';
import { adminUser, coachUser, mockNoSession, mockSession } from '@/test/api-mocks';
import { anyGreeting } from '@/test/greeting';
import { server } from '@/test/msw-server';
import { renderRoutes } from '@/test/render-routes';
import {
  MARKS,
  ROLL_CALLS,
  forgetSignedOutUser,
  readCachedUser,
  readMarks,
  requestResult,
  transaction,
  writeCachedUser,
} from './offline-db';
import { failBatch, queueTaps, storeOpenedRollCall } from './offline-queue';
import {
  ANA,
  NEVER_ANSWERS,
  ROLL_CALL_PATH,
  SERVER_NOW,
  TODAY,
  apiError,
  comeBackOnline,
  goOffline,
  mockRollCall,
  session,
  useDeviceClock,
} from './test-fixtures';

useDeviceClock();
// TanStack Query keeps what the `offline` event told it for the whole file.
beforeEach(() => onlineManager.setOnline(true));

const OFFER = 'Abrir chamada guardada neste aparelho';
const SESSION_ERROR = /Não foi possível verificar sua sessão/;

interface Stored {
  user?: CurrentUser;
  n: number;
  date?: string;
  startTime?: string | null;
  title?: string;
  targetName?: string;
}

const assignmentId = (n: number) => `0198c7a0-0000-7000-8000-0000000b000${n}`;
const sessionId = (n: number) => `0198c7a0-0000-7000-8000-0000000a000${n}`;

/** A roll call this phone kept, written the way opening it online writes it. */
async function store({
  user = coachUser,
  n,
  date = TODAY,
  startTime = '19:00',
  title = 'Velocidade e saída',
  targetName = 'Sub-14 manhã',
}: Stored) {
  await storeOpenedRollCall(
    user.id,
    { ...session(), id: sessionId(n), assignmentId: assignmentId(n), date },
    { title, targetName, date, startTime, endTime: null, locationName: null },
    0,
  );
}

const remember = (user: CurrentUser = coachUser) =>
  writeCachedUser({
    ...user,
    derivedRoles: [],
    coachId: null,
    actingFor: [],
    coachedAthleteCount: 0,
  });

const queueAna = (n: number, user: CurrentUser = coachUser) =>
  queueTaps(user.id, sessionId(n), [{ athleteId: ANA, fullName: 'Ana Lima', status: 'present' }]);

/** The installed app opening at `/` without signal. */
async function openHomeOffline() {
  goOffline();
  const rendered = renderRoutes('/');
  expect(await screen.findByText(SESSION_ERROR)).toBeVisible();
  return rendered;
}

/**
 * The read of the phone's database ends after the error shows: a read queued after it answers
 * after it, and one macrotask lets React draw.
 */
async function settleDatabase() {
  await act(async () => {
    await readCachedUser().catch(() => undefined);
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
}

async function expectNothingOffered() {
  await settleDatabase();
  expect(screen.queryByText(OFFER)).not.toBeInTheDocument();
  expect(screen.queryAllByRole('link')).toHaveLength(0);
}

const offeredLinks = async () => {
  await screen.findByText(OFFER);
  return screen.getAllByRole('link');
};

/** Opens the roll call online as the coach, then "closes the app". */
async function openedOnlineThenClosed() {
  mockRollCall();
  renderRoutes(ROLL_CALL_PATH);
  await screen.findByRole('listitem', { name: 'Ana Lima' });
  await waitFor(async () => expect(await readCachedUser()).toBeDefined());
  cleanup();
  server.resetHandlers();
}

describe('the session error screen without network', () => {
  it('offers the roll call kept on this phone', async () => {
    await openedOnlineThenClosed();

    await openHomeOffline();

    const link = await screen.findByRole('link', { name: OFFER });
    expect(link).toHaveAttribute('href', ROLL_CALL_PATH);
  });

  it('offers it on any other route too', async () => {
    await openedOnlineThenClosed();

    goOffline();
    renderRoutes('/semana');

    const link = await screen.findByRole('link', { name: OFFER });
    expect(link).toHaveAttribute('href', ROLL_CALL_PATH);
  });

  it('offers it when /auth/me gets no answer in time (weak signal)', async () => {
    await remember();
    await store({ n: 1 });
    vi.useRealTimers();
    vi.useFakeTimers({
      toFake: ['Date', 'setTimeout', 'clearTimeout'],
      shouldAdvanceTime: true,
    });
    vi.setSystemTime(SERVER_NOW);
    server.use(http.get('*/api/auth/me', NEVER_ANSWERS));
    renderRoutes('/');
    expect(screen.queryByText(OFFER)).not.toBeInTheDocument();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS);
    });

    expect(await screen.findByRole('link', { name: OFFER })).toHaveAttribute(
      'href',
      `/chamada/${assignmentId(1)}`,
    );
  });

  it('offers an older roll call that still has marks to send', async () => {
    await remember();
    await store({ n: 1, date: '2026-11-25' });
    await queueAna(1);

    await openHomeOffline();

    expect(await screen.findByRole('link', { name: OFFER })).toHaveAttribute(
      'href',
      `/chamada/${assignmentId(1)}`,
    );
  });

  it('lists several with title, group or athlete and date, newest first', async () => {
    await remember();
    await store({ n: 1, date: '2026-11-25', title: 'Resistência', targetName: 'Sub-16' });
    await queueAna(1);
    await store({ n: 2, startTime: '08:00', title: 'Saltos', targetName: 'Eva Martins' });
    await store({ n: 3, startTime: '19:00' });

    await openHomeOffline();

    const links = await offeredLinks();
    expect(links.map((link) => link.getAttribute('href'))).toEqual(
      [3, 2, 1].map((n) => `/chamada/${assignmentId(n)}`),
    );
    expect(within(links[0]!).getByText('Velocidade e saída')).toBeVisible();
    expect(within(links[0]!).getByText('Sub-14 manhã')).toBeVisible();
    expect(within(links[0]!).getByText('quarta-feira, 02/12/2026')).toBeVisible();
    expect(within(links[1]!).getByText('Eva Martins')).toBeVisible();
    expect(within(links[2]!).getByText('Resistência')).toBeVisible();
    expect(within(links[2]!).getByText('quarta-feira, 25/11/2026')).toBeVisible();
  });

  it('lists exactly two as two links, each with its title, not as a single button', async () => {
    await remember();
    await store({ n: 1, startTime: '08:00', title: 'Saltos', targetName: 'Eva Martins' });
    await store({ n: 2, startTime: '19:00' });

    await openHomeOffline();

    const links = await offeredLinks();
    expect(links.map((link) => link.getAttribute('href'))).toEqual(
      [2, 1].map((n) => `/chamada/${assignmentId(n)}`),
    );
    expect(screen.getByRole('heading', { name: OFFER })).toBeVisible();
    expect(within(links[0]!).getByText('Velocidade e saída')).toBeVisible();
    expect(within(links[1]!).getByText('Saltos')).toBeVisible();
  });

  it('takes "today" from the Rio Verde calendar, not from UTC', async () => {
    await remember();
    await store({ n: 1 });
    // 22:00 of `TODAY` in Rio Verde, already the next day in UTC.
    vi.setSystemTime(new Date('2026-12-03T01:00:00.000Z'));

    await openHomeOffline();

    expect(await screen.findByRole('link', { name: OFFER })).toBeVisible();
  });

  it('does not offer a past roll call with nothing to send', async () => {
    await remember();
    await store({ n: 1, date: '2026-12-01' });

    await openHomeOffline();

    await expectNothingOffered();
  });

  it('does not offer a past roll call whose marks the server refused', async () => {
    await remember();
    await store({ n: 1, date: '2026-12-01' });
    await queueAna(1);
    await failBatch(coachUser.id, await readMarks(coachUser.id), 'Mês fechado.');

    await openHomeOffline();

    await expectNothingOffered();
  });
});

describe('nothing is offered', () => {
  it('without a remembered user', async () => {
    await store({ n: 1 });
    await queueAna(1);

    await openHomeOffline();

    await expectNothingOffered();
  });

  it('for the roll calls and the queued marks of another user', async () => {
    await store({ n: 1 });
    await queueAna(1);
    await store({ n: 2, date: '2026-11-25', user: coachUser });
    await remember(adminUser);

    await openHomeOffline();

    await expectNothingOffered();
  });

  it('after "Sair", even with marks left to send', async () => {
    await openedOnlineThenClosed();
    await remember();
    await queueTaps(coachUser.id, session().id, [
      { athleteId: ANA, fullName: 'Ana Lima', status: 'present' },
    ]);
    await forgetSignedOutUser(coachUser.id);

    await openHomeOffline();

    await expectNothingOffered();
    expect(await readMarks(coachUser.id)).toHaveLength(1);
  });

  it('on a 401, which goes to /entrar and leaves nothing for a later offline opening', async () => {
    await openedOnlineThenClosed();
    mockNoSession();
    const { router } = renderRoutes('/');
    await waitFor(() => expect(router.state.location.pathname).toBe('/entrar'));
    expect(screen.queryByText(OFFER)).not.toBeInTheDocument();
    await waitFor(async () => expect(await readCachedUser()).toBeUndefined());
    cleanup();

    await openHomeOffline();

    await expectNothingOffered();
  });

  it('after a 401 answered to any other request of a screen', async () => {
    await openedOnlineThenClosed();
    mockSession(coachUser);
    server.use(
      http.get('*/api/assignments/week', () =>
        apiError(401, 'unauthorized', 'Entre para continuar.'),
      ),
    );
    const { router } = renderRoutes('/semana');
    const uninstall = installUnauthorizedHandler({ router });
    await waitFor(() => expect(router.state.location.pathname).toBe('/entrar'));
    uninstall();
    await waitFor(async () => expect(await readCachedUser()).toBeUndefined());
    cleanup();

    await openHomeOffline();

    await expectNothingOffered();
  });

  it('after a 401 seen only by the session check of a public page', async () => {
    await openedOnlineThenClosed();
    mockNoSession();
    const { router } = renderRoutes('/entrar');
    expect(await screen.findByRole('heading', { name: 'Entrar' })).toBeVisible();
    await waitFor(async () => expect(await readCachedUser()).toBeUndefined());
    expect(router.state.location.pathname).toBe('/entrar');
    cleanup();

    await openHomeOffline();
    await expectNothingOffered();
    cleanup();

    goOffline();
    renderRoutes(ROLL_CALL_PATH);
    expect(await screen.findByText(SESSION_ERROR)).toBeVisible();
    expect(screen.queryByRole('listitem', { name: 'Ana Lima' })).not.toBeInTheDocument();
  });

  it('after a server error answer', async () => {
    await openedOnlineThenClosed();
    server.use(http.get('*/api/auth/me', () => apiError(500, 'internal_error', 'Erro interno.')));
    renderRoutes('/');
    expect(await screen.findByText(SESSION_ERROR)).toBeVisible();

    await expectNothingOffered();
  });

  it('after a gateway error page, even if the phone then reports no network', async () => {
    await openedOnlineThenClosed();
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    server.use(
      http.get('*/api/auth/me', () => new HttpResponse('<h1>Bad gateway</h1>', { status: 502 })),
    );
    renderRoutes('/');
    expect(await screen.findByText(SESSION_ERROR)).toBeVisible();

    await expectNothingOffered();
  });
});

describe('the roll call route when the first check gets an error answer', () => {
  it.each([
    ['a server error', () => apiError(500, 'internal_error', 'Erro interno.')],
    ['a gateway error page', () => new HttpResponse('<h1>Bad gateway</h1>', { status: 502 })],
  ])(
    'shows the session error, not the stored roll call, after %s and a loss of signal',
    async (_name, answer) => {
      await openedOnlineThenClosed();
      vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
      server.use(http.get('*/api/auth/me', answer));

      renderRoutes(ROLL_CALL_PATH);

      expect(await screen.findByText(SESSION_ERROR)).toBeVisible();
      await settleDatabase();
      expect(screen.queryByRole('listitem', { name: 'Ana Lima' })).not.toBeInTheDocument();
      expect(await readCachedUser()).toBeDefined();
    },
  );
});

describe('following the offered roll call', () => {
  it('opens the stored list; taps are queued and sent when the same user is back', async () => {
    await openedOnlineThenClosed();
    await openHomeOffline();
    const user = userEvent.setup();

    await user.click(await screen.findByRole('link', { name: OFFER }));

    const ana = await screen.findByRole('listitem', { name: 'Ana Lima' });
    await user.click(within(ana).getByRole('button', { name: 'Presente' }));
    await waitFor(() => expect(within(ana).getByText('pendente')).toBeVisible());
    expect(await readMarks(coachUser.id)).toHaveLength(1);

    server.resetHandlers();
    const { batches } = mockRollCall();
    comeBackOnline();

    await waitFor(() => expect(batches.flat().map((mark) => mark.athleteId)).toEqual([ANA]));
    await waitFor(() => expect(screen.getByTestId('save-state')).toHaveTextContent(/^Salvo$/));
  });

  it('then shows the session error again on any other screen', async () => {
    await openedOnlineThenClosed();
    const { router } = await openHomeOffline();
    await userEvent.setup().click(await screen.findByRole('link', { name: OFFER }));
    await screen.findByRole('listitem', { name: 'Ana Lima' });

    await act(() => router.navigate('/semana'));

    expect(await screen.findByText(SESSION_ERROR)).toBeVisible();
    expect(screen.queryByRole('heading', { name: 'Minha semana' })).not.toBeInTheDocument();
    expect(queryAccountButton()).not.toBeInTheDocument();
    expect(await screen.findByRole('link', { name: OFFER })).toBeVisible();
  });

  it('reads the remembered user again on coming back to the roll call', async () => {
    await openedOnlineThenClosed();
    const { router } = await openHomeOffline();
    await userEvent.setup().click(await screen.findByRole('link', { name: OFFER }));
    await screen.findByRole('listitem', { name: 'Ana Lima' });
    await act(() => router.navigate('/semana'));
    await screen.findByText(SESSION_ERROR);
    // The coach signed out in another tab.
    await forgetSignedOutUser(coachUser.id);
    // Every change of the page: not even for a moment may the shell open as the coach.
    let shownAsCoach = false;
    const observer = new MutationObserver(() => {
      shownAsCoach ||= document.body.textContent.includes(coachUser.fullName);
    });
    observer.observe(document.body, { childList: true, subtree: true });

    await act(() => router.navigate(ROLL_CALL_PATH));

    expect(await screen.findByText(SESSION_ERROR)).toBeVisible();
    await settleDatabase();
    observer.disconnect();
    expect(shownAsCoach).toBe(false);
    expect(screen.queryByRole('listitem', { name: 'Ana Lima' })).not.toBeInTheDocument();
  });
});

describe('leaving the offline roll call', () => {
  it('renders no other screen without a confirmed session', async () => {
    await openedOnlineThenClosed();
    goOffline();
    const { router } = renderRoutes(ROLL_CALL_PATH);
    await screen.findByRole('listitem', { name: 'Ana Lima' });

    await act(() => router.navigate('/semana'));

    expect(await screen.findByText(SESSION_ERROR)).toBeVisible();
    expect(screen.queryByRole('heading', { name: 'Minha semana' })).not.toBeInTheDocument();
    expect(queryAccountButton()).not.toBeInTheDocument();
  });
});

/** The phone reports the signal lost while the panel is open: `goOffline` only fails requests. */
const loseSignal = () => void act(() => void window.dispatchEvent(new Event('offline')));

describe('when the signal drops with the panel open', () => {
  it('"Tentar novamente" ends on the session error with the roll call offered again', async () => {
    await openedOnlineThenClosed();
    await openHomeOffline();
    await screen.findByRole('link', { name: OFFER });
    loseSignal();

    await userEvent.setup().click(screen.getByRole('button', { name: 'Tentar novamente' }));

    expect(await screen.findByText(SESSION_ERROR)).toBeVisible();
    expect(await screen.findByRole('link', { name: OFFER })).toHaveAttribute(
      'href',
      ROLL_CALL_PATH,
    );
  });

  it('following the link opens the stored roll call, and no other screen', async () => {
    await openedOnlineThenClosed();
    const { router } = await openHomeOffline();
    const link = await screen.findByRole('link', { name: OFFER });
    loseSignal();

    await userEvent.setup().click(link);

    expect(await screen.findByRole('listitem', { name: 'Ana Lima' })).toBeVisible();

    await act(() => router.navigate('/semana'));
    expect(await screen.findByText(SESSION_ERROR)).toBeVisible();
    expect(screen.queryByRole('heading', { name: 'Minha semana' })).not.toBeInTheDocument();
  });

  it('confirms the session and sends the queue by itself when the signal returns', async () => {
    await openedOnlineThenClosed();
    await queueTaps(coachUser.id, session().id, [
      { athleteId: ANA, fullName: 'Ana Lima', status: 'present' },
    ]);
    await openHomeOffline();
    loseSignal();

    server.resetHandlers();
    const { batches } = mockRollCall();
    comeBackOnline();

    expect(await screen.findByRole('heading', { level: 1, name: anyGreeting })).toBeInTheDocument();
    await waitFor(() => expect(batches.flat().map((mark) => mark.athleteId)).toEqual([ANA]));
  });

  it('sends the taps made on the roll call opened after the drop', async () => {
    await openedOnlineThenClosed();
    await openHomeOffline();
    const link = await screen.findByRole('link', { name: OFFER });
    loseSignal();
    const user = userEvent.setup();
    await user.click(link);
    const ana = await screen.findByRole('listitem', { name: 'Ana Lima' });
    await user.click(within(ana).getByRole('button', { name: 'Presente' }));
    await waitFor(() => expect(within(ana).getByText('pendente')).toBeVisible());

    server.resetHandlers();
    const { batches } = mockRollCall();
    comeBackOnline();

    await waitFor(() => expect(batches.flat().map((mark) => mark.athleteId)).toEqual([ANA]));
    await waitFor(() => expect(screen.getByTestId('save-state')).toHaveTextContent(/^Salvo$/));
  });
});

describe('the session error screen keeps working', () => {
  it('"Tentar novamente" offers again while offline and opens the page once online', async () => {
    await openedOnlineThenClosed();
    await openHomeOffline();
    const user = userEvent.setup();
    await screen.findByRole('link', { name: OFFER });

    await user.click(screen.getByRole('button', { name: 'Tentar novamente' }));
    expect(await screen.findByRole('link', { name: OFFER })).toBeVisible();

    server.resetHandlers();
    mockSession(coachUser);
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
    await user.click(screen.getByRole('button', { name: 'Tentar novamente' }));
    expect(await screen.findByRole('heading', { level: 1, name: anyGreeting })).toBeInTheDocument();
  });

  it.each([
    ['has no IndexedDB', () => undefined as unknown as IDBFactory],
    [
      'refuses to open the database',
      () => {
        const factory = new IDBFactory();
        factory.open = () => {
          throw new DOMException('denied', 'SecurityError');
        };
        return factory;
      },
    ],
  ])('when the browser %s', async (_case, factory) => {
    globalThis.indexedDB = factory();
    await openHomeOffline();
    await expectNothingOffered();

    server.resetHandlers();
    mockSession(coachUser);
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
    await userEvent.setup().click(screen.getByRole('button', { name: 'Tentar novamente' }));
    expect(await screen.findByRole('heading', { level: 1, name: anyGreeting })).toBeInTheDocument();
  });

  it('skips malformed entries and still offers the good one', async () => {
    await remember();
    await store({ n: 1 });
    await queueAna(1);
    await transaction([ROLL_CALLS, MARKS], 'readwrite', async (tx) => {
      const rollCalls = tx.objectStore(ROLL_CALLS);
      const base = { userId: coachUser.id, records: [], openedAt: SERVER_NOW.toISOString() };
      const header = { title: 'x', targetName: 'y', date: TODAY, startTime: null };
      const broken = [
        { sessionId: 'no-header', assignmentId: 'a' },
        { sessionId: 'no-assignment', header },
        { sessionId: 'bad-date', assignmentId: 'b', header: { ...header, date: '2026-13-45' } },
        { sessionId: 'no-date', assignmentId: 'c', header: { title: 'x', targetName: 'y' } },
        { sessionId: 'no-records', assignmentId: 'd', header, records: undefined },
      ];
      for (const entry of broken) {
        await requestResult(rollCalls.put({ ...base, ...entry }));
        // With a mark waiting, so the date does not decide it.
        await requestResult(
          tx.objectStore(MARKS).add({
            userId: coachUser.id,
            sessionId: entry.sessionId,
            state: 'pending',
          }),
        );
      }
    });

    await openHomeOffline();

    const link = await screen.findByRole('link', { name: OFFER });
    expect(link).toHaveAttribute('href', `/chamada/${assignmentId(1)}`);
  });
});
