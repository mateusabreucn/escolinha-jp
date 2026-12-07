import {
  getApiAssignmentsByIdAttendanceQueryKey,
  getApiAttendanceJustificationsQueryKey,
  getApiAttendanceReportQueryKey,
  getApiAthletesByIdAttendanceQueryKey,
  type AttendanceJustification,
  type CurrentUser,
} from '@escolinha/api-client';
import type { QueryClient } from '@tanstack/react-query';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  coachProfile,
  guardianUser,
  managementUser,
  mockCatalogs,
  mockCoachProfile,
  mockProfile,
} from '@/features/athletes/test-fixtures';
import { coachUser, errorBody, mockSession } from '@/test/api-mocks';
import { server } from '@/test/msw-server';
import { renderRoutes } from '@/test/render-routes';
import {
  ATHLETE_ID,
  holdAnswer,
  justification,
  mockAttendanceMonth,
  mockJustifications,
  mockQueue,
  useFixedToday,
} from './justification-fixtures';
import { PENDING_QUEUE_QUERY, rollCallQueryKey } from './query-keys';

useFixedToday();

const PROFILE = `/atletas/${ATHLETE_ID}?aba=frequencia`;
const AREA = `/minha-area/${ATHLETE_ID}?aba=frequencia`;

const decided = {
  decidedAt: '2026-11-10T12:00:00.000Z',
  decidedBy: { userId: 'user-coach', fullName: 'Caio Treinador' },
  canDecide: true,
};
const ACCEPTED = justification({
  ...decided,
  id: '0198c7a0-0000-7000-8000-00000000f002',
  fromDate: '2026-11-09',
  toDate: '2026-11-13',
  status: 'accepted',
  decisionNote: 'Boa viagem!',
});
const REFUSED = justification({
  ...decided,
  id: '0198c7a0-0000-7000-8000-00000000f003',
  fromDate: '2026-11-02',
  toDate: '2026-11-02',
  status: 'refused',
});

const ACCEPTED_PERIOD = '09/11/2026 a 13/11/2026';
const REFUSED_PERIOD = '02/11/2026';
const NOTE_FIELD = 'Observação (opcional)';
const OLD_NOTE_WARNING = 'A observação anterior será apagada, mesmo que você não escreva outra.';
const SAVE_ERROR = 'Não foi possível salvar a decisão. Tente novamente.';
const LATE_ERROR = `A decisão sobre a justificativa de ${ACCEPTED_PERIOD} não foi salva. Tente novamente.`;

beforeEach(() => {
  mockSession(managementUser);
  mockCatalogs();
  mockProfile();
  mockAttendanceMonth();
  mockQueue(() => []);
  server.use(
    http.get('*/api/athletes/:id/week', () =>
      HttpResponse.json({ week: '2026-W49', assignments: [] }),
    ),
  );
});

type User = ReturnType<typeof userEvent.setup>;

const item = async (period: string) =>
  within(await screen.findByRole('list', { name: 'Justificativas do atleta' })).findByRole(
    'listitem',
    { name: period },
  );

const changeButton = async (period: string) =>
  within(await item(period)).getByRole('button', { name: /^Mudar decisão/ });

async function open(user: User, period: string) {
  await user.click(await changeButton(period));
  return screen.getByRole('dialog');
}

interface Sent {
  id: string;
  body: unknown;
}

/**
 * The athlete's list with both decided ones, and a `POST …/decision` that records what it gets.
 * `answer` replaces the 200; `held` keeps the answer back until `release()`.
 */
function mockDecided({ answer, slow = false }: { answer?: () => Response; slow?: boolean } = {}) {
  const state = new Map<string, AttendanceJustification>([
    [ACCEPTED.id, ACCEPTED],
    [REFUSED.id, REFUSED],
  ]);
  const calls = mockJustifications(() => [...state.values()]);
  const sent: Sent[] = [];
  const { held, release } = holdAnswer();
  server.use(
    http.post('*/api/attendance/justifications/:id/decision', async ({ request, params }) => {
      const id = String(params.id);
      const body = (await request.json()) as { decision: 'accepted' | 'refused'; note?: string };
      sent.push({ id, body });
      if (slow) await held;
      if (answer) return answer();
      const next = {
        ...(state.get(id) as AttendanceJustification),
        status: body.decision,
        decisionNote: body.note ?? null,
      };
      state.set(id, next);
      return HttpResponse.json(next);
    }),
  );
  return { sent, calls, release };
}

describe('"Mudar decisão" in the athlete\'s justifications', () => {
  const asManagement = () => PROFILE;
  const asCoachOfTheAthlete = () => {
    mockSession(coachUser);
    mockCoachProfile(coachProfile());
    return PROFILE;
  };
  const inMyArea = () => {
    // A coach who is also this athlete's guardian opens it from "Minha área".
    const user: CurrentUser = { ...guardianUser, roles: ['coach'] };
    mockSession(user);
    return AREA;
  };

  it.each([
    ['the profile tab, for management', asManagement],
    ['the profile tab, for a coach of the athlete', asCoachOfTheAthlete],
    ['"Minha área"', inMyArea],
  ])('is offered on the decided ones in %s', async (_where, enter) => {
    mockDecided();
    renderRoutes(enter());

    const accepted = await changeButton(ACCEPTED_PERIOD);
    expect(accepted).toHaveAccessibleName(`Mudar decisão da justificativa de ${ACCEPTED_PERIOD}`);
    expect(accepted).toHaveTextContent('Mudar decisão');
    expect(accepted).toHaveClass('min-h-11');
    expect(await changeButton(REFUSED_PERIOD)).toBeVisible();
  });

  it('is not offered on pending or cancelled ones, or without `canDecide`', async () => {
    mockJustifications(() => [
      justification({ canDecide: true }),
      justification({
        ...decided,
        id: 'cancelled-1',
        fromDate: '2026-12-01',
        toDate: '2026-12-01',
        status: 'cancelled',
      }),
      { ...ACCEPTED, canDecide: false },
      { ...REFUSED, canDecide: false },
    ]);
    renderRoutes(PROFILE);

    for (const period of ['02/12/2026', '01/12/2026', ACCEPTED_PERIOD, REFUSED_PERIOD]) {
      expect(
        within(await item(period)).queryByRole('button', { name: /^Mudar decisão/ }),
      ).not.toBeInTheDocument();
    }
  });
});

describe('the confirmation of a changed decision', () => {
  it.each([
    [ACCEPTED_PERIOD, 'Recusar', 'refused', ACCEPTED.id, 'Justificativa recusada.', 'Recusada'],
    [REFUSED_PERIOD, 'Aceitar', 'accepted', REFUSED.id, 'Justificativa aceita.', 'Aceita'],
  ])(
    'names the athlete and %s and offers only "%s"',
    async (period, action, decision, id, done, status) => {
      const { sent } = mockDecided();
      const user = userEvent.setup();
      renderRoutes(PROFILE);

      const dialog = await open(user, period);

      expect(dialog).toHaveAccessibleName(`${action} a justificativa de Maria Souza?`);
      expect(dialog).toHaveTextContent(period);
      expect(
        within(dialog)
          .getAllByRole('button')
          .map((button) => button.textContent),
      ).toEqual(['Cancelar', action]);
      expect(within(dialog).getByLabelText(NOTE_FIELD)).toHaveValue('');

      await user.click(within(dialog).getByRole('button', { name: action }));

      expect(await screen.findByText(done)).toBeVisible();
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(sent).toEqual([{ id, body: { decision } }]);
      await waitFor(async () => expect(await item(period)).toHaveTextContent(status));
    },
  );

  it('sends the new note, which replaces the old one', async () => {
    const { sent } = mockDecided();
    const user = userEvent.setup();
    renderRoutes(PROFILE);
    const dialog = await open(user, ACCEPTED_PERIOD);
    expect(within(dialog).getByText(OLD_NOTE_WARNING)).toBeVisible();
    expect(within(dialog).getByText('A família vê esta observação.')).toBeVisible();
    await user.type(within(dialog).getByLabelText(NOTE_FIELD), '  Sem comprovante.  ');

    await user.click(within(dialog).getByRole('button', { name: 'Recusar' }));

    await waitFor(async () =>
      expect(await item(ACCEPTED_PERIOD)).toHaveTextContent('Sem comprovante.'),
    );
    expect(await item(ACCEPTED_PERIOD)).not.toHaveTextContent('Boa viagem!');
    expect(sent).toEqual([
      { id: ACCEPTED.id, body: { decision: 'refused', note: 'Sem comprovante.' } },
    ]);
  });

  it('does not speak of an old note when there is none', async () => {
    mockDecided();
    const user = userEvent.setup();
    renderRoutes(PROFILE);

    const dialog = await open(user, REFUSED_PERIOD);

    expect(within(dialog).queryByText(OLD_NOTE_WARNING)).not.toBeInTheDocument();
  });

  it('sends one request for a double tap', async () => {
    const { sent, release } = mockDecided({ slow: true });
    const user = userEvent.setup();
    renderRoutes(PROFILE);
    const dialog = await open(user, ACCEPTED_PERIOD);
    const submit = within(dialog).getByRole('button', { name: 'Recusar' });

    // Two taps before the screen has redrawn the button as disabled.
    fireEvent.click(submit);
    fireEvent.click(submit);

    await waitFor(() => expect(sent.length).toBeGreaterThan(0));
    release();
    expect(await screen.findByText('Justificativa recusada.')).toBeVisible();
    expect(sent).toHaveLength(1);
  });

  it.each([
    [
      409,
      'attendance_month_closed',
      'A frequência de novembro de 2026 está fechada.',
      'A frequência de novembro de 2026 está fechada.',
    ],
    [403, 'forbidden', 'x', 'Você não tem permissão para fazer isto.'],
    [
      404,
      'justification_not_found',
      'Justificativa não encontrada.',
      'Justificativa não encontrada.',
    ],
  ])('says why on %i %s and reads the list again', async (status, code, message, shown) => {
    const { calls } = mockDecided({
      answer: () => HttpResponse.json(errorBody(code, message), { status }),
    });
    const user = userEvent.setup();
    renderRoutes(PROFILE);
    const dialog = await open(user, ACCEPTED_PERIOD);
    const before = calls.count;

    await user.click(within(dialog).getByRole('button', { name: 'Recusar' }));

    expect(await screen.findByText(shown)).toBeVisible();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await waitFor(() => expect(calls.count).toBeGreaterThan(before));
  });

  it.each([
    [
      'a server error',
      () => HttpResponse.json(errorBody('internal_error', 'boom'), { status: 500 }),
    ],
    ['no network', () => HttpResponse.error()],
  ])('stays open with an error on %s', async (_what, answer) => {
    mockDecided({ answer });
    const user = userEvent.setup();
    renderRoutes(PROFILE);
    const dialog = await open(user, ACCEPTED_PERIOD);
    await user.type(within(dialog).getByLabelText(NOTE_FIELD), 'Sem comprovante.');

    await user.click(within(dialog).getByRole('button', { name: 'Recusar' }));

    expect(await within(dialog).findByText(SAVE_ERROR)).toBeVisible();
    expect(within(dialog).queryByText('boom')).not.toBeInTheDocument();
    expect(within(dialog).getByLabelText(NOTE_FIELD)).toHaveValue('Sem comprovante.');
    expect(within(dialog).getByRole('button', { name: 'Recusar' })).toBeEnabled();
  });

  it('can be sent again after an error', async () => {
    let failures = 1;
    mockDecided();
    server.use(
      http.post(
        '*/api/attendance/justifications/:id/decision',
        () => {
          failures -= 1;
          return HttpResponse.error();
        },
        { once: true },
      ),
    );
    const user = userEvent.setup();
    renderRoutes(PROFILE);
    const dialog = await open(user, ACCEPTED_PERIOD);
    await user.click(within(dialog).getByRole('button', { name: 'Recusar' }));
    expect(await within(dialog).findByText(SAVE_ERROR)).toBeVisible();

    await user.click(within(dialog).getByRole('button', { name: 'Recusar' }));

    expect(await screen.findByText('Justificativa recusada.')).toBeVisible();
    expect(failures).toBe(0);
  });
});

describe('what is read again after a changed decision', () => {
  const KEYS = {
    month: getApiAthletesByIdAttendanceQueryKey({
      path: { id: ATHLETE_ID },
      query: { month: '2026-11' },
    }),
    report: getApiAttendanceReportQueryKey({ query: { month: '2026-11' } }),
    rollCall: rollCallQueryKey('user-management', 'assignment-1'),
    assignmentRollCall: getApiAssignmentsByIdAttendanceQueryKey({ path: { id: 'assignment-1' } }),
  };

  /** What other screens left in the cache. */
  function seed(queryClient: QueryClient) {
    for (const key of Object.values(KEYS)) queryClient.setQueryData(key, { seeded: true });
  }

  const invalidated = (queryClient: QueryClient) =>
    Object.fromEntries(
      Object.entries(KEYS).map(([name, key]) => [
        name,
        queryClient.getQueryState(key)?.isInvalidated,
      ]),
    );
  const ALL = { month: true, report: true, rollCall: true, assignmentRollCall: true };

  async function refuseAndLeave(user: User, sent: Sent[], leave: 'Cancelar' | 'Escape') {
    const dialog = await open(user, ACCEPTED_PERIOD);
    await user.click(within(dialog).getByRole('button', { name: 'Recusar' }));
    await waitFor(() => expect(sent).toHaveLength(1));
    if (leave === 'Escape') await user.keyboard('{Escape}');
    else await user.click(within(dialog).getByRole('button', { name: 'Cancelar' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  }

  it('reads the list, month, report, queue and badge, and roll call', async () => {
    const { calls } = mockDecided();
    const queue = mockQueue(() => []);
    const months = mockAttendanceMonth();
    const user = userEvent.setup();
    const { queryClient } = renderRoutes(PROFILE);
    const dialog = await open(user, ACCEPTED_PERIOD);
    // The badge of "Frequência" reads the queue; the key holds the `baseUrl` of the test setup.
    const queueKey = getApiAttendanceJustificationsQueryKey(PENDING_QUEUE_QUERY);
    await waitFor(() => expect(queryClient.getQueryData(queueKey)).toBeDefined());
    seed(queryClient);
    const before = { list: calls.count, queue: queue.count, month: months.asked.length };

    await user.click(within(dialog).getByRole('button', { name: 'Recusar' }));

    await waitFor(() => expect(calls.count).toBeGreaterThan(before.list));
    await waitFor(() => expect(queue.count).toBeGreaterThan(before.queue));
    await waitFor(() => expect(months.asked.length).toBeGreaterThan(before.month));
    expect(invalidated(queryClient)).toEqual(ALL);
  });

  it.each(['Cancelar', 'Escape'] as const)(
    'reads them also when the dialog was closed with %s while the request was out',
    async (leave) => {
      const { sent, calls, release } = mockDecided({ slow: true });
      const user = userEvent.setup();
      const { queryClient } = renderRoutes(PROFILE);
      await refuseAndLeave(user, sent, leave);
      seed(queryClient);
      const before = calls.count;

      release();

      expect(await screen.findByText('Justificativa recusada.')).toBeVisible();
      await waitFor(() => expect(calls.count).toBeGreaterThan(before));
      expect(invalidated(queryClient)).toEqual(ALL);
    },
  );

  it('reads them also when the viewer left the "Frequência" tab', async () => {
    const { sent, release } = mockDecided({ slow: true });
    const user = userEvent.setup();
    const { queryClient } = renderRoutes(PROFILE);
    await refuseAndLeave(user, sent, 'Cancelar');
    await user.click(screen.getByRole('tab', { name: 'Esporte' }));
    seed(queryClient);

    release();

    await waitFor(() => expect(invalidated(queryClient)).toEqual(ALL));
  });

  it('says why a refusal arrived late, above the list, and reads it again', async () => {
    const message = 'A frequência de novembro de 2026 está fechada.';
    const { sent, calls, release } = mockDecided({
      slow: true,
      answer: () =>
        HttpResponse.json(errorBody('attendance_month_closed', message), { status: 409 }),
    });
    const user = userEvent.setup();
    renderRoutes(PROFILE);
    await refuseAndLeave(user, sent, 'Cancelar');
    const before = calls.count;

    release();

    expect(await screen.findByText(message)).toBeVisible();
    await waitFor(() => expect(calls.count).toBeGreaterThan(before));
  });

  it('says which decision was not saved when another failure arrives late', async () => {
    const { sent, release } = mockDecided({ slow: true, answer: () => HttpResponse.error() });
    const user = userEvent.setup();
    renderRoutes(PROFILE);
    await refuseAndLeave(user, sent, 'Cancelar');

    release();

    expect(await screen.findByRole('alert')).toHaveTextContent(LATE_ERROR);
  });

  it.each([
    ['a success', undefined, 'Justificativa recusada.'],
    ['a failure', () => HttpResponse.error(), LATE_ERROR],
  ])(
    'leaves the dialog of another justification alone on %s that arrives late',
    async (_what, answer, shown) => {
      const { sent, release } = mockDecided({ slow: true, ...(answer ? { answer } : {}) });
      const user = userEvent.setup();
      renderRoutes(PROFILE);
      await refuseAndLeave(user, sent, 'Cancelar');
      const other = await open(user, REFUSED_PERIOD);
      await user.type(within(other).getByLabelText(NOTE_FIELD), 'Chegou o atestado.');

      release();

      expect(await screen.findByText(shown)).toBeInTheDocument();
      expect(screen.getByRole('dialog')).toBe(other);
      expect(other).toHaveAccessibleName('Aceitar a justificativa de Maria Souza?');
      expect(within(other).getByLabelText(NOTE_FIELD)).toHaveValue('Chegou o atestado.');
      expect(within(other).getByRole('button', { name: 'Aceitar' })).toBeEnabled();
      expect(within(other).queryByRole('alert')).not.toBeInTheDocument();
      expect(sent).toHaveLength(1);
    },
  );
});
