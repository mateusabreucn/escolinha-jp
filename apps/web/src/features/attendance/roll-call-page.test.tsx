import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it, vi } from 'vitest';
import { deferred, detail } from '@/features/trainings/assignment-fixtures';
import { coachUser } from '@/test/api-mocks';
import { server } from '@/test/msw-server';
import { renderRoutes } from '@/test/render-routes';
import {
  ANA,
  ASSIGNMENT_ID,
  BRUNO,
  CARLA,
  DAVI,
  EVA,
  ROLL_CALL_PATH,
  SERVER_NOW,
  apiError,
  applyAll,
  comeBackOnline,
  goOffline,
  mockRollCall,
  record,
  serverHeaders,
  useDeviceClock,
  type SentMark,
} from './test-fixtures';

useDeviceClock();

function openScreen() {
  const rendered = renderRoutes(ROLL_CALL_PATH);
  return { ...rendered, user: userEvent.setup() };
}

const row = (name: string) => screen.findByRole('listitem', { name });
const saveState = () => screen.getByTestId('save-state');

/** The row changes only once the tap is committed to IndexedDB, so this waits for it. */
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

async function tap(user: ReturnType<typeof userEvent.setup>, name: string, label: string) {
  await user.click(within(await row(name)).getByRole('button', { name: label }));
}

describe('opening the roll call', () => {
  it('shows the header, the counters and one row per athlete with P, F and J', async () => {
    mockRollCall();
    openScreen();

    expect(await screen.findByRole('heading', { level: 1, name: 'Chamada' })).toBeVisible();
    expect(await screen.findByText('Velocidade e saída')).toBeVisible();
    expect(screen.getByText('Sub-14 manhã')).toBeVisible();
    expect(screen.getByText(/19:00 às 20:30/)).toBeVisible();

    const ana = await row('Ana Lima');
    for (const label of ['Presente', 'Falta', 'Justificado']) {
      const button = within(ana).getByRole('button', { name: label });
      expect(button).toHaveAttribute('aria-pressed', 'false');
      expect(button).toHaveClass('min-h-11', 'min-w-11');
    }
    expect(within(await row('Bruno Souza')).getByText('Afastado')).toBeVisible();
    expect(
      within(await row('Bruno Souza')).getByRole('button', { name: 'Justificado' }),
    ).toHaveAttribute('aria-pressed', 'true');
    expect(within(await row('Carla Dias')).getByText('Justificado')).toBeVisible();
    const davi = await row('Davi Rocha');
    expect(within(davi).getByText('Justificativa pendente')).toBeVisible();
    expect(within(davi).getByText('Treino personalizado')).toBeVisible();

    const counters = screen.getByRole('group', { name: 'Contagem' });
    expect(counters).toHaveTextContent(/Presenças\s*0/);
    expect(counters).toHaveTextContent(/Faltas justificadas\s*2/);
    expect(counters).toHaveTextContent(/Sem marcação\s*2/);
    expect(saveState()).toHaveTextContent('Salvo');
  });

  it('asks for persistent storage and says what the phone keeps', async () => {
    const persist = vi.fn(() => Promise.resolve(true));
    Object.defineProperty(navigator, 'storage', { value: { persist }, configurable: true });
    mockRollCall();
    openScreen();

    await row('Ana Lima');
    expect(persist).toHaveBeenCalled();
    expect(screen.getByText(/celular perdido/i)).toBeInTheDocument();
    expect(screen.getByText(/iPhone/)).toBeInTheDocument();
    Reflect.deleteProperty(navigator, 'storage');
  });

  it('says it needs the internet once when it was never opened and there is no signal', async () => {
    mockRollCall();
    server.use(
      http.post('*/api/assignments/:id/attendance', () => HttpResponse.error()),
      http.get('*/api/assignments/:id', () => HttpResponse.error()),
    );
    openScreen();

    expect(
      await screen.findByText(/Sem internet\. Abra a chamada com internet uma vez/),
    ).toBeVisible();
  });

  it('shows the API message when the training is in the future', async () => {
    mockRollCall();
    const message = 'A chamada abre no dia do treino.';
    server.use(
      http.post('*/api/assignments/:id/attendance', () =>
        apiError(409, 'attendance_not_open_yet', message),
      ),
    );
    openScreen();

    expect(await screen.findByText(message)).toBeVisible();
  });
});

describe('marking', () => {
  it('shows "Salvo" only after the server confirmed the mark', async () => {
    const hold = deferred();
    mockRollCall({
      marks: async (records) => {
        await hold.promise;
        return applyAll(records);
      },
    });
    const { user } = openScreen();

    await tap(user, 'Ana Lima', 'Presente');

    const ana = await expectPressed('Ana Lima', 'Presente');
    expect(within(ana).getByText('pendente')).toBeVisible();
    expect(await screen.findByText('Salvando…')).toBeVisible();
    expect(saveState()).not.toHaveTextContent('Salvo');

    hold.release();
    await waitFor(() => expect(saveState()).toHaveTextContent(/^Salvo$/));
    expect(within(ana).queryByText('pendente')).not.toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Contagem' })).toHaveTextContent(/Presenças\s*1/);
  });

  it('marks only the unmarked athletes with "Marcar todos presentes"', async () => {
    const { batches } = mockRollCall();
    const { user } = openScreen();

    await row('Ana Lima');
    await user.click(screen.getByRole('button', { name: 'Marcar todos presentes' }));

    await waitFor(() => expect(batches.flat()).toHaveLength(3));
    await waitFor(() => expect(saveState()).toHaveTextContent(/^Salvo$/));
    const sent = batches.flat().map((mark) => [mark.athleteId, mark.status]);
    expect(sent).toEqual([
      [ANA, 'present'],
      [CARLA, 'present'],
      [DAVI, 'present'],
    ]);
    expect(sent.some(([athleteId]) => athleteId === BRUNO)).toBe(false);
  });

  it('clears a mark when the pressed button is tapped again', async () => {
    const { batches } = mockRollCall({ records: [record({ status: 'absent' })] });
    const { user } = openScreen();

    await tap(user, 'Ana Lima', 'Falta');

    await waitFor(() => expect(batches.flat()).toHaveLength(1));
    expect(batches[0]?.[0]?.status).toBeNull();
  });
});

describe('the offline queue', () => {
  it('keeps a tap made without signal across a reload, with the cached user', async () => {
    mockRollCall();
    const first = openScreen();
    await row('Ana Lima');

    goOffline();
    await tap(first.user, 'Ana Lima', 'Falta');
    expect(
      await screen.findByText('Sem internet: as marcações ficam guardadas neste aparelho'),
    ).toBeVisible();

    // A reload with no network: `/auth/me` fails too, the screen comes from this phone.
    cleanup();
    openScreen();

    const ana = await expectPressed('Ana Lima', 'Falta');
    expect(within(ana).getByText('pendente')).toBeVisible();
    expect(screen.getByText('Velocidade e saída')).toBeVisible();
    expect(saveState()).toHaveTextContent(
      'Sem internet: as marcações ficam guardadas neste aparelho',
    );
    // Adding and removing need the internet.
    expect(screen.queryByRole('button', { name: 'Incluir atleta' })).not.toBeInTheDocument();
    expect(
      within(ana).queryByRole('button', { name: 'Remover da chamada' }),
    ).not.toBeInTheDocument();
  });

  it('sends the queue when the signal comes back', async () => {
    mockRollCall();
    const { user } = openScreen();
    await row('Ana Lima');
    goOffline();
    await tap(user, 'Ana Lima', 'Presente');
    await screen.findByText('Sem internet: as marcações ficam guardadas neste aparelho');

    server.resetHandlers();
    const { batches } = mockRollCall();
    comeBackOnline();

    await waitFor(() => expect(saveState()).toHaveTextContent(/^Salvo$/));
    expect(batches.flat().map((mark) => mark.athleteId)).toEqual([ANA]);
  });

  it('keeps the marks pending after a server error and retries later', async () => {
    let fail = true;
    const { batches } = mockRollCall({
      marks: (records) => (fail ? HttpResponse.json({}, { status: 503 }) : applyAll(records)),
    });
    const { user } = openScreen();

    await tap(user, 'Ana Lima', 'Presente');
    await waitFor(() => expect(saveState()).toHaveTextContent('1 pendente'));

    fail = false;
    comeBackOnline();
    await waitFor(() => expect(saveState()).toHaveTextContent(/^Salvo$/));
    expect(batches).toHaveLength(2);
  });

  it('keeps the marks pending after a 401 in the middle of a sync', async () => {
    mockRollCall({
      marks: () => apiError(401, 'unauthorized', 'Entre para continuar.'),
    });
    const { user } = openScreen();

    await tap(user, 'Ana Lima', 'Presente');

    await waitFor(() => expect(saveState()).toHaveTextContent('1 pendente'));
    expect(screen.queryByText('Não enviadas')).not.toBeInTheDocument();
  });
});

describe('answers of the server', () => {
  it('lists a rejected mark with its reason until "Descartar"', async () => {
    mockRollCall({
      marks: (records) =>
        HttpResponse.json(
          {
            applied: [],
            stale: [],
            rejected: records.map((mark) => ({ ...mark, code: 'athlete_removed' })),
          },
          { headers: serverHeaders() },
        ),
    });
    const { user } = openScreen();

    await tap(user, 'Ana Lima', 'Presente');

    const failed = await screen.findByRole('region', { name: 'Não enviadas' });
    const item = within(failed).getByRole('listitem');
    expect(item).toHaveTextContent('Ana Lima');
    expect(item).toHaveTextContent('Presente');
    expect(item).toHaveTextContent('Atleta removido(a) desta chamada.');
    expect(saveState()).not.toHaveTextContent(/^Salvo$/);

    await userEvent
      .setup()
      .click(within(item).getByRole('button', { name: 'Descartar a marcação de Ana Lima' }));
    await waitFor(() =>
      expect(screen.queryByRole('region', { name: 'Não enviadas' })).not.toBeInTheDocument(),
    );
    expect(saveState()).toHaveTextContent(/^Salvo$/);
  });

  it('moves the whole batch to "Não enviadas" on a closed month', async () => {
    const message = 'O mês 12/2026 está fechado para alterações.';
    mockRollCall({ marks: () => apiError(409, 'attendance_month_closed', message) });
    const { user } = openScreen();

    await tap(user, 'Ana Lima', 'Presente');
    await tap(user, 'Davi Rocha', 'Falta');

    const failed = await screen.findByRole('region', { name: 'Não enviadas' });
    await waitFor(() => expect(within(failed).getAllByRole('listitem')).toHaveLength(2));
    expect(within(failed).getAllByText(message)).toHaveLength(2);
  });

  it('shows the stored value when a newer mark won', async () => {
    mockRollCall({
      marks: (records) =>
        HttpResponse.json(
          {
            applied: [],
            stale: records.map((mark) => ({
              ...mark,
              current: { status: 'absent', markedAt: SERVER_NOW.toISOString() },
            })),
            rejected: [],
          },
          { headers: serverHeaders() },
        ),
    });
    const { user } = openScreen();

    await tap(user, 'Ana Lima', 'Presente');

    const ana = await expectPressed('Ana Lima', 'Falta');
    await waitFor(() => expect(within(ana).getByText(/marcação mais recente/)).toBeVisible());
    expect(screen.queryByRole('region', { name: 'Não enviadas' })).not.toBeInTheDocument();
    expect(saveState()).toHaveTextContent(/^Salvo$/);
  });

  it('clears quietly a stale answer already superseded by a later tap', async () => {
    const hold = deferred();
    let call = 0;
    const { batches } = mockRollCall({
      marks: async (records) => {
        call += 1;
        if (call > 1) return applyAll(records);
        await hold.promise;
        return HttpResponse.json(
          {
            applied: [],
            stale: records.map((mark) => ({
              ...mark,
              current: { status: null, markedAt: null },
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
    // A correction made while the first batch is still in flight.
    await tap(user, 'Ana Lima', 'Falta');
    hold.release();

    await waitFor(() => expect(saveState()).toHaveTextContent(/^Salvo$/));
    expect(batches[1]?.map((mark) => mark.status)).toEqual(['absent']);
    const ana = await expectPressed('Ana Lima', 'Falta');
    expect(within(ana).queryByText(/marcação mais recente/)).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Não enviadas' })).not.toBeInTheDocument();
  });
});

describe('the phone clock', () => {
  const FIVE_MINUTES = 5 * 60_000;
  const markedAtOf = (batches: SentMark[][]) => new Date(batches[0]?.[0]?.markedAt ?? '').getTime();

  describe('five minutes ahead', () => {
    useDeviceClock(() => new Date(SERVER_NOW.getTime() + FIVE_MINUTES));

    it('sends the tap at the server time', async () => {
      const { batches } = mockRollCall();
      const { user } = openScreen();

      await tap(user, 'Ana Lima', 'Presente');

      await waitFor(() => expect(batches).toHaveLength(1));
      expect(Math.abs(markedAtOf(batches) - SERVER_NOW.getTime())).toBeLessThan(2_000);
    });
  });

  describe('five minutes behind', () => {
    useDeviceClock(() => new Date(SERVER_NOW.getTime() - FIVE_MINUTES));

    it('sends the tap at the server time', async () => {
      const { batches } = mockRollCall();
      const { user } = openScreen();

      await tap(user, 'Ana Lima', 'Presente');

      await waitFor(() => expect(batches).toHaveLength(1));
      expect(Math.abs(markedAtOf(batches) - SERVER_NOW.getTime())).toBeLessThan(2_000);
    });
  });
});

describe('adding and removing athletes', () => {
  it('adds an athlete picked from the list, marked present', async () => {
    mockRollCall();
    const adds: unknown[] = [];
    server.use(
      http.get('*/api/athletes/picker', () =>
        HttpResponse.json({
          athletes: [
            {
              id: EVA,
              fullName: 'Eva Martins',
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
      http.post('*/api/attendance/sessions/:id/athletes', async ({ request }) => {
        adds.push(await request.json());
        return HttpResponse.json(
          record({
            athleteId: EVA,
            fullName: 'Eva Martins',
            status: 'present',
            effectiveStatus: 'present',
            added: true,
          }),
          { status: 201 },
        );
      }),
    );
    const { user } = openScreen();

    await user.click(await screen.findByRole('button', { name: 'Incluir atleta' }));
    const dialog = await screen.findByRole('dialog', { name: 'Incluir atleta' });
    await user.click(await within(dialog).findByRole('radio', { name: /Eva Martins/ }));
    await user.click(within(dialog).getByRole('button', { name: 'Incluir' }));

    await expectPressed('Eva Martins', 'Presente');
    expect(adds).toEqual([{ athleteId: EVA }]);
  });

  it('removes an athlete only with a reason', async () => {
    mockRollCall();
    const removals: unknown[] = [];
    server.use(
      http.post('*/api/attendance/sessions/:id/athletes/:athleteId/remove', async ({ request }) => {
        removals.push(await request.json());
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const { user } = openScreen();

    await user.click(
      within(await row('Davi Rocha')).getByRole('button', { name: 'Remover da chamada' }),
    );
    const dialog = await screen.findByRole('dialog', { name: 'Remover Davi Rocha da chamada?' });
    await user.click(within(dialog).getByRole('button', { name: 'Remover' }));
    expect(await within(dialog).findByText('Informe o motivo.')).toBeVisible();
    expect(removals).toHaveLength(0);

    await user.type(within(dialog).getByLabelText('Motivo'), 'Saiu do grupo antes desta data');
    await user.click(within(dialog).getByRole('button', { name: 'Remover' }));

    await waitFor(() =>
      expect(screen.queryByRole('listitem', { name: 'Davi Rocha' })).not.toBeInTheDocument(),
    );
    expect(removals).toEqual([{ reason: 'Saiu do grupo antes desta data' }]);
  });
});

describe('who sends the marks', () => {
  it('never sends a queue when another user is signed in on the server', async () => {
    const { batches } = mockRollCall();
    const { user } = openScreen();
    await row('Ana Lima');

    // Someone else signed in from another tab before the sync ran.
    let checks = 0;
    server.use(
      http.get('*/api/auth/me', () => {
        checks += 1;
        return HttpResponse.json({ ...coachUser, id: 'user-other', fullName: 'Outra Pessoa' });
      }),
    );
    await tap(user, 'Ana Lima', 'Presente');

    await waitFor(() => expect(checks).toBeGreaterThan(0));
    await waitFor(() => expect(saveState()).toHaveTextContent('1 pendente'));
    expect(batches).toHaveLength(0);
  });
});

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

/** The scheduled training answers with a new title, so a test can see the reopen was stored. */
const REOPENED_TITLE = 'Velocidade e saída (reaberta)';

describe('an older open answer never rolls back what the sync confirmed', () => {
  it('keeps a mark the sync confirmed while the reopen was in flight', async () => {
    await leaveAnaPendingOffline();
    const putAnswered = deferred();
    mockRollCall({
      marks: (records) => {
        putAnswered.release();
        return applyAll(records);
      },
    });
    // The open answer (read before the batch) arrives only after the batch was applied.
    server.use(
      http.get('*/api/assignments/:id', async ({ params }) => {
        if (params.id !== ASSIGNMENT_ID) return undefined;
        await putAnswered.promise;
        await new Promise((resolve) => setTimeout(resolve, 20));
        return HttpResponse.json(
          detail({ training: { ...detail().training, title: REOPENED_TITLE } }),
        );
      }),
    );
    openScreen();

    expect(await screen.findByText(REOPENED_TITLE)).toBeVisible();
    await expectPressed('Ana Lima', 'Presente');
    expect(saveState()).toHaveTextContent(/^Salvo$/);
    expect(screen.getByRole('group', { name: 'Contagem' })).toHaveTextContent(/Presenças\s*1/);
  });

  it('keeps an athlete added while an older open answer was in flight', async () => {
    mockRollCall();
    openScreen();
    await row('Ana Lima');
    cleanup();

    const hold = deferred();
    server.use(
      http.get('*/api/assignments/:id', async ({ params }) => {
        if (params.id !== ASSIGNMENT_ID) return undefined;
        await hold.promise;
        return HttpResponse.json(
          detail({ training: { ...detail().training, title: REOPENED_TITLE } }),
        );
      }),
      http.get('*/api/athletes/picker', () =>
        HttpResponse.json({
          athletes: [
            {
              id: EVA,
              fullName: 'Eva Martins',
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
        HttpResponse.json(
          record({
            athleteId: EVA,
            fullName: 'Eva Martins',
            status: 'present',
            effectiveStatus: 'present',
            added: true,
          }),
          { status: 201 },
        ),
      ),
    );
    const { user } = openScreen();
    await user.click(await screen.findByRole('button', { name: 'Incluir atleta' }));
    const dialog = await screen.findByRole('dialog', { name: 'Incluir atleta' });
    await user.click(await within(dialog).findByRole('radio', { name: /Eva Martins/ }));
    await user.click(within(dialog).getByRole('button', { name: 'Incluir' }));
    await row('Eva Martins');

    hold.release();
    expect(await screen.findByText(REOPENED_TITLE)).toBeVisible();
    expect(screen.getByRole('listitem', { name: 'Eva Martins' })).toBeInTheDocument();
  });

  it('keeps an athlete removed while an older open answer was in flight out of the list', async () => {
    mockRollCall();
    openScreen();
    await row('Ana Lima');
    cleanup();

    const hold = deferred();
    server.use(
      http.get('*/api/assignments/:id', async ({ params }) => {
        if (params.id !== ASSIGNMENT_ID) return undefined;
        await hold.promise;
        return HttpResponse.json(
          detail({ training: { ...detail().training, title: REOPENED_TITLE } }),
        );
      }),
      http.post(
        '*/api/attendance/sessions/:id/athletes/:athleteId/remove',
        () => new HttpResponse(null, { status: 204 }),
      ),
    );
    const { user } = openScreen();
    await user.click(
      within(await row('Davi Rocha')).getByRole('button', { name: 'Remover da chamada' }),
    );
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText('Motivo'), 'Saiu do grupo');
    await user.click(within(dialog).getByRole('button', { name: 'Remover' }));
    await waitFor(() =>
      expect(screen.queryByRole('listitem', { name: 'Davi Rocha' })).not.toBeInTheDocument(),
    );

    hold.release();
    expect(await screen.findByText(REOPENED_TITLE)).toBeVisible();
    expect(screen.queryByRole('listitem', { name: 'Davi Rocha' })).not.toBeInTheDocument();
  });
});

describe('marks of a roll call whose opening is refused', () => {
  it('stay listed with "Descartar" and the API message, without the list of athletes', async () => {
    await leaveAnaPendingOffline();
    mockRollCall({
      marks: () => apiError(404, 'attendance_session_not_found', 'Chamada não encontrada.'),
    });
    server.use(
      http.post('*/api/assignments/:id/attendance', () =>
        apiError(404, 'assignment_not_found', 'Treino não encontrado.'),
      ),
    );
    const { user } = openScreen();

    const failed = await screen.findByRole('region', { name: 'Não enviadas' });
    await waitFor(() =>
      expect(within(failed).getByRole('listitem')).toHaveTextContent(
        'Você não tem mais acesso a esta chamada.',
      ),
    );
    expect(within(failed).getByRole('listitem')).toHaveTextContent('Ana Lima: Presente');
    expect(screen.getByText('Treino agendado não encontrado.')).toBeVisible();
    expect(screen.queryByRole('listitem', { name: 'Bruno Souza' })).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Marcar todos presentes' }),
    ).not.toBeInTheDocument();

    await user.click(
      within(failed).getByRole('button', { name: 'Descartar a marcação de Ana Lima' }),
    );
    await waitFor(() =>
      expect(screen.queryByRole('region', { name: 'Não enviadas' })).not.toBeInTheDocument(),
    );
    expect(screen.queryByText(/não enviada/)).not.toBeInTheDocument();
  });

  it('stay reachable offline after the access was refused', async () => {
    await leaveAnaPendingOffline();
    mockRollCall({
      marks: () => apiError(404, 'attendance_session_not_found', 'Chamada não encontrada.'),
    });
    server.use(
      http.post('*/api/assignments/:id/attendance', () =>
        apiError(404, 'assignment_not_found', 'Treino não encontrado.'),
      ),
    );
    openScreen();
    await screen.findByRole('button', { name: 'Descartar a marcação de Ana Lima' });
    cleanup();

    goOffline();
    openScreen();

    expect(
      await screen.findByRole('button', { name: 'Descartar a marcação de Ana Lima' }),
    ).toBeVisible();
    expect(screen.queryByRole('listitem', { name: 'Bruno Souza' })).not.toBeInTheDocument();
  });
});
