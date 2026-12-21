import { eventTypeLabels } from '@escolinha/shared';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { beforeEach, describe, expect, it } from 'vitest';
import { routes } from '@/router';
import {
  coachProfile,
  guardianUser,
  managementUser,
  mockCatalogs,
  mockCoachProfile,
  mockProfile,
} from '@/features/athletes/test-fixtures';
import {
  derivedUser,
  maria,
  MARIA_ID,
  mockAthletes,
  pedro,
  PEDRO_ID,
} from '@/features/my-area/test-fixtures';
import { coachUser, errorBody, mockSession } from '@/test/api-mocks';
import { server } from '@/test/msw-server';
import { renderRoutes } from '@/test/render-routes';
import {
  ATHLETE_ID,
  attendanceMonth,
  attendanceSession,
  mockAttendanceMonth,
  mockJustifications,
  useFixedToday,
} from './justification-fixtures';
import { pick } from '@/test/select';

useFixedToday();

const AREA = `/minha-area/${ATHLETE_ID}?aba=frequencia`;
const PROFILE = `/atletas/${ATHLETE_ID}?aba=frequencia`;

beforeEach(() => {
  mockSession(guardianUser);
  mockCatalogs();
  mockProfile();
  mockJustifications();
  server.use(
    http.get('*/api/athletes/:id/week', () =>
      HttpResponse.json({ week: '2026-W49', assignments: [] }),
    ),
  );
});

const panel = () => screen.findByRole('tabpanel', { name: 'Frequência' });

/** The list item of one day, by its heading. */
async function day(date: string) {
  return within(await panel()).findByRole('listitem', { name: new RegExp(date) });
}

describe('"Minha área" → Frequência: the month', () => {
  it('shows the current month, its percentage and the day counts', async () => {
    const { asked } = mockAttendanceMonth();
    renderRoutes(AREA);

    const tab = await panel();
    expect(await within(tab).findByRole('heading', { name: 'Dezembro de 2026' })).toBeVisible();
    expect(await within(tab).findByText('50%')).toBeVisible();
    const counts = within(tab).getByRole('group', { name: 'Dias no mês' });
    expect(counts).toHaveTextContent('Presenças1');
    expect(counts).toHaveTextContent('Faltas1');
    expect(counts).toHaveTextContent('Faltas justificadas1');
    expect(asked[0]).toEqual({ athleteId: ATHLETE_ID, month: '2026-12' });
  });

  it('lists each day with its sessions and the shared status labels', async () => {
    mockAttendanceMonth();
    renderRoutes(AREA);

    const first = await day('01/12');
    expect(within(first).getByText('terça-feira, 01/12')).toBeVisible();
    expect(within(first).getByRole('group', { name: 'Situação do dia' })).toHaveTextContent(
      'Presente',
    );
    const sessions = within(first).getAllByRole('listitem');
    expect(sessions).toHaveLength(2);
    expect(sessions[0]).toHaveTextContent('Velocidade e saída');
    expect(sessions[0]).toHaveTextContent('Sub-14 manhã');
    expect(sessions[0]).toHaveTextContent('07:30 às 09:00');
    expect(sessions[0]).toHaveTextContent('Presente');
    expect(sessions[1]).toHaveTextContent('Força em casa');
    expect(sessions[1]).toHaveTextContent('Treino individual');
    expect(sessions[1]).toHaveTextContent('Sem marcação');

    const second = await day('02/12');
    expect(second).toHaveTextContent('Falta');
    expect(second).toHaveTextContent('Justificativa pendente');

    const third = await day('03/12');
    expect(third).toHaveTextContent('Justificado');
    expect(third).toHaveTextContent('Afastado');
  });

  it('labels an event day with the event title and type, not a training and group', async () => {
    mockAttendanceMonth((month) =>
      attendanceMonth({
        month,
        days: [
          {
            date: '2026-12-04',
            status: 'present',
            sessions: [
              attendanceSession({
                assignmentId: null,
                training: null,
                group: null,
                event: {
                  id: '0198c7a0-0000-7000-8000-00000000c001',
                  title: 'Festival de Atletismo',
                  type: 'foundation_event',
                },
                startTime: null,
                endTime: null,
              }),
            ],
          },
        ],
      }),
    );
    renderRoutes(AREA);

    const line = within(await day('04/12')).getByRole('listitem');
    expect(line).toHaveTextContent('Festival de Atletismo');
    expect(line).toHaveTextContent(eventTypeLabels.foundation_event);
    expect(line).toHaveTextContent('Presente');
    expect(line).not.toHaveTextContent('Treino individual');
    expect(line).not.toHaveTextContent('Sem horário');
  });

  it('shows "Afastado" only when the training counts as excused', async () => {
    mockAttendanceMonth((month) =>
      attendanceMonth({
        month,
        days: [
          {
            date: '2026-12-03',
            status: 'present',
            sessions: [
              attendanceSession({
                status: 'present',
                effectiveStatus: 'present',
                note: 'Afastado',
              }),
            ],
          },
        ],
      }),
    );
    renderRoutes(AREA);

    const third = await day('03/12');
    expect(third).toHaveTextContent('Presente');
    expect(third).not.toHaveTextContent('Afastado');
  });

  it('shows "—" when there is no percentage and "Sem marcação" for a day nobody marked', async () => {
    mockAttendanceMonth((month) =>
      attendanceMonth({
        month,
        summary: {
          present: 0,
          absent: 0,
          excused: 0,
          expectedDays: 0,
          percentage: null,
          belowThreshold: false,
        },
        days: [{ date: '2026-12-04', status: null, sessions: [] }],
      }),
    );
    renderRoutes(AREA);

    const tab = await panel();
    expect(await within(tab).findByText('—')).toBeVisible();
    expect(await day('04/12')).toHaveTextContent('Sem marcação');
  });

  it('shows the below-threshold note only when the API says the month is below', async () => {
    mockAttendanceMonth((month) => {
      const base = attendanceMonth({ month });
      return month === '2026-11'
        ? { ...base, summary: { ...base.summary, belowThreshold: true } }
        : base;
    });
    const user = userEvent.setup();
    renderRoutes(AREA);

    const tab = await panel();
    await within(tab).findByText('50%');
    expect(within(tab).queryByText(/abaixo do mínimo/)).not.toBeInTheDocument();

    await user.click(within(tab).getByRole('button', { name: 'Mês anterior' }));

    expect(
      await within(tab).findByText('Frequência abaixo do mínimo definido pela fundação.'),
    ).toBeVisible();
  });

  it('moves between months, keeps the month in the address and never goes past the current one', async () => {
    const { asked } = mockAttendanceMonth();
    const user = userEvent.setup();
    const { router } = renderRoutes(AREA);
    const tab = await panel();
    expect(within(tab).getByRole('button', { name: 'Próximo mês' })).toBeDisabled();

    await user.click(within(tab).getByRole('button', { name: 'Mês anterior' }));
    await user.click(within(tab).getByRole('button', { name: 'Mês anterior' }));

    expect(await within(tab).findByRole('heading', { name: 'Outubro de 2026' })).toBeVisible();
    expect(router.state.location.search).toBe('?aba=frequencia&mes=2026-10');
    await waitFor(() => expect(asked.at(-1)?.month).toBe('2026-10'));

    await user.click(within(tab).getByRole('button', { name: 'Próximo mês' }));
    expect(await within(tab).findByRole('heading', { name: 'Novembro de 2026' })).toBeVisible();
  });

  it.each(['2027-03', 'junho', '2026-13'])(
    'falls back to the current month for ?mes=%s',
    async (mes) => {
      const { asked } = mockAttendanceMonth();
      renderRoutes(`${AREA}&mes=${mes}`);

      const tab = await panel();
      expect(await within(tab).findByRole('heading', { name: 'Dezembro de 2026' })).toBeVisible();
      await waitFor(() => expect(asked.map((one) => one.month)).toEqual(['2026-12']));
    },
  );

  it('works for each child of the area switcher, keeping the tab and the month', async () => {
    mockSession(derivedUser([maria, pedro]));
    mockAthletes([maria, pedro]);
    const { asked } = mockAttendanceMonth((month, athleteId) => {
      const base = attendanceMonth({ month });
      return athleteId === PEDRO_ID
        ? { ...base, summary: { ...base.summary, percentage: 91 } }
        : base;
    });
    const user = userEvent.setup();
    const { router } = renderRoutes(`/minha-area/${MARIA_ID}?aba=frequencia&mes=2026-11`);
    await within(await panel()).findByText('50%');

    await pick(user, screen.getByRole('combobox', { name: 'Área' }), PEDRO_ID);

    await waitFor(async () => expect(await panel()).toHaveTextContent('91%'));
    expect(router.state.location.pathname).toBe(`/minha-area/${PEDRO_ID}`);
    expect(router.state.location.search).toBe('?aba=frequencia&mes=2026-11');
    expect(asked.at(-1)).toEqual({ athleteId: PEDRO_ID, month: '2026-11' });
  });
});

describe('Frequência: a day that did not count', () => {
  const REASON = 'A chamada não foi feita, então este dia não entra na conta.';
  /** A roll call nobody took: nothing stored, whatever the justification or leave says. */
  const notTaken = (effectiveStatus: 'excused' | null, sessionId = 'not-taken') =>
    attendanceSession({ sessionId, status: null, effectiveStatus });
  const dayStatus = async () =>
    within(await day('04/12')).getByRole('group', { name: 'Situação do dia' });

  function mockDay(status: 'present' | null, sessions: ReturnType<typeof attendanceSession>[]) {
    mockAttendanceMonth((month) =>
      attendanceMonth({ month, days: [{ date: '2026-12-04', status, sessions }] }),
    );
  }

  it.each([
    ['"Minha área"', AREA, guardianUser],
    ['the athlete profile', PROFILE, managementUser],
  ])('reads "Não contou" and says why in %s', async (_where, path, user) => {
    mockSession(user);
    mockDay(null, [notTaken(null, 'unmarked'), notTaken('excused')]);
    renderRoutes(path);

    expect(await dayStatus()).toHaveTextContent(/^Não contou$/);
    const card = await day('04/12');
    expect(within(card).getByText(REASON)).toBeVisible();
    // The trainings of the day keep their own status.
    const sessions = within(card).getAllByRole('listitem');
    expect(sessions[0]).toHaveTextContent('Sem marcação');
    expect(sessions[1]).toHaveTextContent('Justificado');
  });

  it('keeps "Sem marcação", with no extra line, when no session has a status either', async () => {
    mockDay(null, [notTaken(null)]);
    renderRoutes(AREA);

    expect(await dayStatus()).toHaveTextContent(/^Sem marcação$/);
    expect(await day('04/12')).not.toHaveTextContent(/Não contou|não entra na conta/);
  });

  it('leaves a day with a status alone when one of its sessions did not count', async () => {
    mockDay('present', [attendanceSession(), notTaken('excused')]);
    renderRoutes(AREA);

    expect(await dayStatus()).toHaveTextContent(/^Presente$/);
    expect(await day('04/12')).not.toHaveTextContent(/Não contou|não entra na conta/);
  });
});

describe('Frequência: coming back to the tab', () => {
  it('reads the month again even when the cached one is still fresh', async () => {
    const { asked } = mockAttendanceMonth();
    // Fresh forever: only `refetchOnMount: 'always'` reads it again.
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false, staleTime: Infinity } },
    });
    render(
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={createMemoryRouter(routes, { initialEntries: [AREA] })} />
      </QueryClientProvider>,
    );
    const user = userEvent.setup();
    await within(await panel()).findByText('50%');
    expect(asked).toHaveLength(1);

    await user.click(screen.getByRole('tab', { name: 'Dados' }));
    await user.click(await screen.findByRole('tab', { name: 'Frequência' }));

    await waitFor(() => expect(asked).toHaveLength(2));
  });
});

describe('Frequência: states', () => {
  it('shows a loading state while the month is read', async () => {
    server.use(http.get('*/api/athletes/:id/attendance', () => new Promise(() => {})));
    renderRoutes(AREA);

    expect(await within(await panel()).findByText('Carregando…')).toBeVisible();
  });

  it('says when the month has no roll call', async () => {
    mockAttendanceMonth((month) => attendanceMonth({ month, days: [] }));
    renderRoutes(AREA);

    expect(await within(await panel()).findByText('Nenhuma chamada neste mês.')).toBeVisible();
  });

  it('offers to try again after an error', async () => {
    server.use(
      http.get('*/api/athletes/:id/attendance', () =>
        HttpResponse.json(errorBody('internal_error', 'boom'), { status: 500 }),
      ),
    );
    const user = userEvent.setup();
    renderRoutes(AREA);
    const tab = await panel();
    expect(await within(tab).findByText('Não foi possível carregar a frequência.')).toBeVisible();
    expect(within(tab).queryByText('boom')).not.toBeInTheDocument();

    mockAttendanceMonth();
    await user.click(within(tab).getByRole('button', { name: 'Tentar novamente' }));

    expect(await within(tab).findByText('50%')).toBeVisible();
  });

  it('shows a denied state, with nothing to send, when the API answers 404', async () => {
    server.use(
      http.get('*/api/athletes/:id/attendance', () =>
        HttpResponse.json(errorBody('athlete_not_found', 'Atleta não encontrado.'), {
          status: 404,
        }),
      ),
      http.get('*/api/athletes/:id/attendance/justifications', () =>
        HttpResponse.json(errorBody('athlete_not_found', 'Atleta não encontrado.'), {
          status: 404,
        }),
      ),
    );
    renderRoutes(AREA);

    const tab = await panel();
    expect(
      await within(tab).findByText('Você não tem acesso à frequência deste atleta.'),
    ).toBeVisible();
    expect(within(tab).queryByRole('button')).not.toBeInTheDocument();
    expect(within(tab).queryByRole('heading', { name: 'Justificativas' })).not.toBeInTheDocument();
  });

  it('keeps every control at least 44 px high', async () => {
    mockAttendanceMonth();
    renderRoutes(AREA);

    const tab = await panel();
    await within(tab).findByText('50%');
    for (const button of within(tab).getAllByRole('button')) {
      expect(button).toHaveClass('min-h-11');
    }
  });
});

describe('Frequência tab on the athlete profile', () => {
  it('shows management the month and "Enviar justificativa"', async () => {
    mockSession(managementUser);
    mockAttendanceMonth();
    renderRoutes(PROFILE);

    const tab = await panel();
    expect(await within(tab).findByText('50%')).toBeVisible();
    expect(within(tab).getByRole('button', { name: 'Enviar justificativa' })).toBeVisible();
  });

  it('shows a coach of the athlete the same tab, month and "Enviar justificativa"', async () => {
    mockSession(coachUser);
    mockCoachProfile(coachProfile());
    mockAttendanceMonth();
    const user = userEvent.setup();
    renderRoutes(`/atletas/${ATHLETE_ID}`);

    await user.click(await screen.findByRole('tab', { name: 'Frequência' }));

    const tab = await panel();
    expect(await within(tab).findByText('50%')).toBeVisible();
    expect(within(tab).getByRole('button', { name: 'Enviar justificativa' })).toBeVisible();
  });

  it("is offered to the athlete's own guardian too", async () => {
    mockAttendanceMonth();
    renderRoutes(AREA);

    const tab = await panel();
    expect(await within(tab).findByRole('button', { name: 'Enviar justificativa' })).toBeVisible();
  });
});
