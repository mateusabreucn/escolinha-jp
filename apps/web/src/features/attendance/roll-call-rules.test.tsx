import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it, vi } from 'vitest';
import { deferred, detail } from '@/features/trainings/assignment-fixtures';
import { coachUser, errorBody } from '@/test/api-mocks';
import { server } from '@/test/msw-server';
import { renderRoutes } from '@/test/render-routes';
import { readRollCall } from './offline-db';
import { queueTaps, storeOpenedRollCall } from './offline-queue';
import {
  ANA,
  ASSIGNMENT_ID,
  DAVI,
  RECORDS,
  ROLL_CALL_PATH,
  SERVER_NOW,
  apiError,
  comeBackOnline,
  goOffline,
  mockRollCall,
  record,
  serverHeaders,
  session,
  useDeviceClock,
} from './test-fixtures';

useDeviceClock();

function openScreen() {
  const rendered = renderRoutes(ROLL_CALL_PATH);
  return { ...rendered, user: userEvent.setup() };
}

const row = (name: string) => screen.findByRole('listitem', { name });
const saveState = () => screen.getByTestId('save-state');
const OPEN_KEY = ['attendance', 'open', coachUser.id, ASSIGNMENT_ID];
const REOPENED_TITLE = 'Velocidade e saída (reaberta)';
const FIVE_MINUTES = 5 * 60_000;

async function tap(user: ReturnType<typeof userEvent.setup>, name: string, label: string) {
  await user.click(within(await row(name)).getByRole('button', { name: label }));
}

async function expectPressed(name: string, label: string) {
  const athlete = await row(name);
  await waitFor(() =>
    expect(within(athlete).getByRole('button', { name: label })).toHaveAttribute(
      'aria-pressed',
      'true',
    ),
  );
  return athlete;
}

/** Opens the roll call online, marks Ana "Presente" without signal, then "closes the app". */
async function leaveAnaPendingOffline() {
  mockRollCall();
  const { user } = openScreen();
  await row('Ana Lima');
  goOffline();
  await tap(user, 'Ana Lima', 'Presente');
  await waitFor(async () =>
    expect(within(await row('Ana Lima')).getByText('pendente')).toBeVisible(),
  );
  cleanup();
  server.resetHandlers();
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
}

/** Opens the roll call once online and leaves the screen. */
async function openOnceOnline() {
  mockRollCall();
  openScreen();
  await row('Ana Lima');
  cleanup();
  server.resetHandlers();
}

/** The scheduled training's header read, held until `hold` is released (an open in flight). */
function holdReopen(hold: { promise: Promise<void> }) {
  server.use(
    http.get('*/api/assignments/:id', async ({ params }) => {
      if (params.id !== ASSIGNMENT_ID) return undefined;
      await hold.promise;
      return HttpResponse.json(
        detail({ training: { ...detail().training, title: REOPENED_TITLE } }),
      );
    }),
  );
}

describe('what the sync sends', () => {
  it('only the latest tap of each athlete', async () => {
    mockRollCall();
    const { user } = openScreen();
    await row('Ana Lima');
    goOffline();
    await tap(user, 'Ana Lima', 'Presente');
    await tap(user, 'Ana Lima', 'Falta');
    await expectPressed('Ana Lima', 'Falta');

    server.resetHandlers();
    const { batches } = mockRollCall();
    comeBackOnline();

    await waitFor(() => expect(saveState()).toHaveTextContent(/^Salvo$/));
    expect(batches.flat().map((mark) => [mark.athleteId, mark.status])).toEqual([[ANA, 'absent']]);
  });

  it('uses the clock offset measured on a sync for the next tap', async () => {
    // The opening says the clocks agree; the first sync answer says the server is 5 min ahead.
    const { batches } = mockRollCall({
      marks: (records) =>
        HttpResponse.json(
          { applied: records, stale: [], rejected: [] },
          { headers: serverHeaders(new Date(SERVER_NOW.getTime() + FIVE_MINUTES)) },
        ),
    });
    const { user } = openScreen();

    await tap(user, 'Ana Lima', 'Presente');
    await waitFor(() => expect(batches).toHaveLength(1));
    await waitFor(() => expect(saveState()).toHaveTextContent(/^Salvo$/));
    await tap(user, 'Davi Rocha', 'Falta');
    await waitFor(() => expect(batches).toHaveLength(2));

    const davi = new Date(batches[1]?.[0]?.markedAt ?? '').getTime();
    expect(Math.abs(davi - (SERVER_NOW.getTime() + FIVE_MINUTES))).toBeLessThan(2_000);
  });
});

describe('a stale answer superseded by a later tap', () => {
  it('leaves the stored value and the row note alone', async () => {
    const hold = deferred();
    let call = 0;
    const { batches } = mockRollCall({
      marks: async (records) => {
        call += 1;
        // The correction stays queued: the server is down for the second batch.
        if (call > 1) return HttpResponse.json({}, { status: 503 });
        await hold.promise;
        return HttpResponse.json(
          {
            applied: [],
            stale: records.map((mark) => ({
              ...mark,
              current: { status: 'excused', markedAt: SERVER_NOW.toISOString() },
            })),
            rejected: [],
          },
          { headers: serverHeaders() },
        );
      },
    });
    const { user } = openScreen();

    await tap(user, 'Ana Lima', 'Presente');
    await waitFor(() => expect(batches).toHaveLength(1));
    await tap(user, 'Ana Lima', 'Falta');
    hold.release();
    await waitFor(() => expect(batches).toHaveLength(2));
    await waitFor(() => expect(saveState()).toHaveTextContent('1 pendente'));

    const stored = await readRollCall(coachUser.id, {
      kind: 'training',
      assignmentId: ASSIGNMENT_ID,
    });
    const ana = stored?.records.find((item) => item.athleteId === ANA);
    expect(ana?.status).toBeNull();
    expect(ana?.overridden).toBeFalsy();
    await expectPressed('Ana Lima', 'Falta');
  });
});

describe('the session', () => {
  it('does not fall back to the cached user on a 5xx from /auth/me', async () => {
    await openOnceOnline();
    server.use(
      http.get('*/api/auth/me', () =>
        HttpResponse.json(errorBody('internal', 'Erro.'), { status: 503 }),
      ),
    );

    openScreen();

    expect(await screen.findByText(/Não foi possível verificar sua sessão/)).toBeVisible();
    expect(screen.queryByRole('listitem', { name: 'Ana Lima' })).not.toBeInTheDocument();
  });

  it('goes to /entrar after a 401 on the marks', async () => {
    let ended = false;
    mockRollCall({
      marks: () => {
        ended = true;
        return apiError(401, 'unauthorized', 'Entre para continuar.');
      },
    });
    server.use(
      http.get('*/api/auth/me', () =>
        ended
          ? HttpResponse.json(errorBody('unauthorized', 'Entre para continuar.'), { status: 401 })
          : HttpResponse.json(coachUser),
      ),
    );
    const { user, router } = openScreen();

    await tap(user, 'Ana Lima', 'Presente');

    await waitFor(() => expect(router.state.location.pathname).toBe('/entrar'));
  });

  it('never sends marks while the screen runs on the cached user', async () => {
    await leaveAnaPendingOffline();
    // The screen's session checks get no answer, while a sync's own check (`no-store`) would be
    // answered: only the rule that the cached user never syncs keeps the marks on the phone.
    const sent: unknown[] = [];
    server.use(
      http.get('*/api/auth/me', ({ request }) =>
        request.headers.get('cache-control') === 'no-store'
          ? HttpResponse.json(coachUser)
          : HttpResponse.error(),
      ),
      http.put('*/api/attendance/sessions/:id/records', async ({ request }) => {
        sent.push(await request.json());
        return HttpResponse.json({ applied: [], stale: [], rejected: [] });
      }),
      http.all('*', () => HttpResponse.error()),
    );
    const { user } = openScreen();
    await tap(user, 'Davi Rocha', 'Falta');
    await waitFor(async () =>
      expect(within(await row('Davi Rocha')).getByText('pendente')).toBeVisible(),
    );

    // A sync started on mount or by the tap would have sent by now; give it a bounded chance.
    await expect(
      waitFor(() => expect(sent.length).toBeGreaterThan(0), { timeout: 500 }),
    ).rejects.toThrow();
  });
});

describe('a failed opening', () => {
  async function settledOpen(queryClient: ReturnType<typeof renderRoutes>['queryClient']) {
    await waitFor(() => expect(queryClient.getQueryState(OPEN_KEY)?.status).toBe('error'));
  }

  it('keeps the stored roll call after a network failure', async () => {
    await openOnceOnline();
    mockRollCall();
    server.use(http.post('*/api/assignments/:id/attendance', () => HttpResponse.error()));

    const { queryClient } = openScreen();
    await settledOpen(queryClient);

    expect(
      await readRollCall(coachUser.id, { kind: 'training', assignmentId: ASSIGNMENT_ID }),
    ).toBeDefined();
    expect(await row('Ana Lima')).toBeVisible();
  });

  it('keeps the stored roll call after a server error', async () => {
    await openOnceOnline();
    mockRollCall();
    server.use(
      http.post('*/api/assignments/:id/attendance', () =>
        HttpResponse.json(errorBody('internal', 'Erro.'), { status: 503 }),
      ),
    );

    const { queryClient } = openScreen();
    await settledOpen(queryClient);

    expect(
      await readRollCall(coachUser.id, { kind: 'training', assignmentId: ASSIGNMENT_ID }),
    ).toBeDefined();
    expect(await row('Ana Lima')).toBeVisible();
  });
});

describe('an open answer in flight', () => {
  it('does not replace a stale answer received meanwhile', async () => {
    await leaveAnaPendingOffline();
    const putAnswered = deferred();
    mockRollCall({
      marks: (records) => {
        putAnswered.release();
        return HttpResponse.json(
          {
            applied: [],
            stale: records.map((mark) => ({
              ...mark,
              current: { status: 'absent', markedAt: SERVER_NOW.toISOString() },
            })),
            rejected: [],
          },
          { headers: serverHeaders() },
        );
      },
    });
    server.use(
      http.get('*/api/assignments/:id', async ({ params }) => {
        if (params.id !== ASSIGNMENT_ID) return undefined;
        // The open answer (read before the batch) arrives once the stale answer is stored.
        await putAnswered.promise;
        await waitFor(async () => {
          const stored = await readRollCall(coachUser.id, {
            kind: 'training',
            assignmentId: ASSIGNMENT_ID,
          });
          expect(stored?.records.find((item) => item.athleteId === ANA)?.overridden).toBe(true);
        });
        return HttpResponse.json(
          detail({ training: { ...detail().training, title: REOPENED_TITLE } }),
        );
      }),
    );
    openScreen();

    expect(await screen.findByText(REOPENED_TITLE)).toBeVisible();
    const ana = await expectPressed('Ana Lima', 'Falta');
    expect(within(ana).getByText(/marcação mais recente/)).toBeVisible();
  });

  it('keeps an athlete removed and added again', async () => {
    await openOnceOnline();
    mockRollCall();
    const hold = deferred();
    holdReopen(hold);
    server.use(
      http.post(
        '*/api/attendance/sessions/:id/athletes/:athleteId/remove',
        () => new HttpResponse(null, { status: 204 }),
      ),
      http.get('*/api/athletes/picker', () =>
        HttpResponse.json({
          athletes: [
            {
              id: DAVI,
              fullName: 'Davi Rocha',
              category: null,
              technicalLevel: null,
              status: 'active',
            },
          ],
          total: 1,
          page: 1,
          pageSize: 20,
        }),
      ),
      http.post('*/api/attendance/sessions/:id/athletes', () =>
        HttpResponse.json(record({ athleteId: DAVI, fullName: 'Davi Rocha', added: true }), {
          status: 201,
        }),
      ),
    );
    const { user } = openScreen();

    await user.click(
      within(await row('Davi Rocha')).getByRole('button', { name: 'Remover da chamada' }),
    );
    const removal = await screen.findByRole('dialog');
    await user.type(within(removal).getByLabelText('Motivo'), 'Engano');
    await user.click(within(removal).getByRole('button', { name: 'Remover' }));
    await waitFor(() =>
      expect(screen.queryByRole('listitem', { name: 'Davi Rocha' })).not.toBeInTheDocument(),
    );
    await user.click(screen.getByRole('button', { name: 'Incluir atleta' }));
    const adding = await screen.findByRole('dialog', { name: 'Incluir atleta' });
    await user.click(await within(adding).findByRole('radio', { name: /Davi Rocha/ }));
    await user.click(within(adding).getByRole('button', { name: 'Incluir' }));
    await row('Davi Rocha');

    hold.release();
    expect(await screen.findByText(REOPENED_TITLE)).toBeVisible();
    expect(screen.getByRole('listitem', { name: 'Davi Rocha' })).toBeInTheDocument();
  });
});

describe('a later opening', () => {
  it('is the source of truth again after a sync', async () => {
    const { batches } = mockRollCall();
    const { user } = openScreen();
    await tap(user, 'Ana Lima', 'Presente');
    await waitFor(() => expect(batches).toHaveLength(1));
    await waitFor(() => expect(saveState()).toHaveTextContent(/^Salvo$/));
    await expectPressed('Ana Lima', 'Presente');
    cleanup();
    server.resetHandlers();

    // Another coach marked Ana absent after this phone's sync.
    mockRollCall({
      records: RECORDS.map((item) =>
        item.athleteId === ANA
          ? {
              ...item,
              status: 'absent',
              effectiveStatus: 'absent',
              markedAt: SERVER_NOW.toISOString(),
            }
          : item,
      ),
    });
    openScreen();

    await expectPressed('Ana Lima', 'Falta');
  });
});

describe('"Não enviadas" on a refused opening', () => {
  it('shows for another roll call refusal, with the marks still waiting', async () => {
    await leaveAnaPendingOffline();
    const message = 'O mês 12/2026 está fechado para alterações.';
    mockRollCall({ marks: () => HttpResponse.json({}, { status: 503 }) });
    server.use(
      http.post('*/api/assignments/:id/attendance', () =>
        apiError(409, 'attendance_month_closed', message),
      ),
    );

    openScreen();

    expect(await screen.findByText(message)).toBeVisible();
    const unsent = await screen.findByRole('region', { name: 'Não enviadas' });
    expect(within(unsent).getByRole('listitem')).toHaveTextContent('Ana Lima: Presente');
    expect(within(unsent).getByRole('listitem')).toHaveTextContent('Aguardando envio.');
  });

  it('lists only the marks of that training', async () => {
    await leaveAnaPendingOffline();
    // A pending mark of another training on the same phone.
    const otherSession = { ...session(), id: 'other-session', assignmentId: 'other-assignment' };
    await storeOpenedRollCall(
      coachUser.id,
      otherSession,
      {
        title: 'Outro treino',
        targetName: 'Sub-16',
        date: '2026-12-02',
        startTime: null,
        endTime: null,
        locationName: null,
      },
      0,
    );
    await queueTaps(coachUser.id, 'other-session', [
      { athleteId: DAVI, fullName: 'Davi Rocha', status: 'absent' },
    ]);
    mockRollCall({ marks: () => HttpResponse.json({}, { status: 503 }) });
    server.use(
      http.post('*/api/assignments/:id/attendance', () =>
        apiError(404, 'assignment_not_found', 'Treino não encontrado.'),
      ),
    );

    openScreen();

    const unsent = await screen.findByRole('region', { name: 'Não enviadas' });
    await waitFor(() => expect(within(unsent).getAllByRole('listitem')).toHaveLength(1));
    expect(within(unsent).getByRole('listitem')).toHaveTextContent('Ana Lima');
    expect(unsent).not.toHaveTextContent('Davi Rocha');
  });

  it('says the marks are not recorded yet, true for waiting and refused ones', async () => {
    await leaveAnaPendingOffline();
    mockRollCall({ marks: () => HttpResponse.json({}, { status: 503 }) });
    server.use(
      http.post('*/api/assignments/:id/attendance', () =>
        apiError(404, 'assignment_not_found', 'Treino não encontrado.'),
      ),
    );

    openScreen();

    const unsent = await screen.findByRole('region', { name: 'Não enviadas' });
    expect(unsent).toHaveTextContent('Estas marcações ainda não foram gravadas.');
    expect(unsent).not.toHaveTextContent('não chegaram ao servidor');
  });
});
