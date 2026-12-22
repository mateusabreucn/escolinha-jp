import {
  getApiAssignmentsByIdAttendanceQueryKey,
  getApiAthletesByIdAttendanceQueryKey,
  type AttendanceMonth,
  type AttendanceMonthChange,
} from '@escolinha/api-client';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';
import { managementUser } from '@/features/athletes/test-fixtures';
import { adminUser, coachUser, errorBody, mockSession } from '@/test/api-mocks';
import { server } from '@/test/msw-server';
import { inToasts, renderRoutes } from '@/test/render-routes';
import { ATHLETE_ID, holdAnswer, mockQueue, useFixedToday } from './justification-fixtures';
import { rollCallQueryKey } from './query-keys';
import {
  attendanceMonthView,
  CAIO_ID,
  CHANGES,
  mockMonth,
  mockReport,
  mockReportGroups,
  reopening,
} from './report-fixtures';

useFixedToday();

const NOVEMBER = '/frequencia?mes=2026-11';
const REASON = 'Faltou lançar a chamada do dia 28.';

beforeEach(() => {
  mockSession(managementUser);
  mockReportGroups();
  mockReport();
});

const status = () => screen.findByRole('region', { name: 'Situação do mês' });
const closed = (month = '2026-11') => attendanceMonthView({ month, status: 'closed' });
const reopened = (overrides: Partial<AttendanceMonth> = {}) =>
  attendanceMonthView({
    month: '2026-11',
    status: 'reopened',
    reopenings: [reopening()],
    ...overrides,
  });

/** The month answers with whatever `state.view` holds at each request. */
function mockMonthState(initial: AttendanceMonth) {
  const state = { view: initial };
  const { asked } = mockMonth((month) => (month === state.view.month ? state.view : closed(month)));
  return { state, asked };
}

describe('the month header', () => {
  it('says an open month closes on day 5 of the next one, with nothing to reopen', async () => {
    mockMonth();
    renderRoutes('/frequencia');

    const region = await status();
    expect(await within(region).findByText('Mês aberto')).toBeVisible();
    expect(region).toHaveTextContent('fecha em 05/01 às 23:59');
    expect(within(region).queryByRole('button')).not.toBeInTheDocument();
  });

  it.each([
    ['management', managementUser],
    ['an admin', adminUser],
  ])('says a month is closed and offers "Reabrir mês" to %s', async (_, user) => {
    mockSession(user);
    mockMonth((month) => closed(month));
    renderRoutes(NOVEMBER);

    const region = await status();
    expect(await within(region).findByText('Mês fechado')).toBeVisible();
    expect(within(region).getByRole('button', { name: 'Reabrir mês' })).toBeVisible();
    expect(within(region).queryByRole('button', { name: 'Fechar mês' })).not.toBeInTheDocument();
  });

  it('says when a reopened month closes again and offers "Fechar mês" to management', async () => {
    mockMonth(() => reopened());
    renderRoutes(NOVEMBER);

    const region = await status();
    expect(await within(region).findByText('Mês reaberto')).toBeVisible();
    expect(within(region).getByText('O mês fecha de novo em 15/12/2026 10:00.')).toBeVisible();
    expect(within(region).getByRole('button', { name: 'Fechar mês' })).toBeVisible();
    expect(within(region).queryByRole('button', { name: 'Reabrir mês' })).not.toBeInTheDocument();
  });

  it('writes the end of a reopening in one format wherever the screen says it', async () => {
    mockMonth(() => reopened());
    renderRoutes(NOVEMBER);

    const region = await status();
    await within(region).findByText('Mês reaberto');
    const ends = [...(region.textContent ?? '').matchAll(/fecha de novo em ([^.]*)\./g)];
    expect(ends.map((end) => end[1])).toEqual(['15/12/2026 10:00', '15/12/2026 10:00']);
  });

  it.each([
    ['closed', closed()],
    ['reopened', reopened()],
  ])('offers a coach no action on a %s month', async (_, view) => {
    mockSession(coachUser);
    mockMonth(() => view);
    renderRoutes(NOVEMBER);

    const region = await status();
    await within(region).findByText(/^Mês (fechado|reaberto)$/);
    expect(within(region).queryByRole('button')).not.toBeInTheDocument();
  });

  it('has loading and error states', async () => {
    server.use(
      http.get('*/api/attendance/months/:month', () =>
        HttpResponse.json(errorBody('internal_error', 'boom'), { status: 500 }),
      ),
    );
    const user = userEvent.setup();
    renderRoutes(NOVEMBER);
    const region = await status();
    expect(
      await within(region).findByText('Não foi possível carregar a situação do mês.'),
    ).toBeVisible();

    mockMonth((month) => closed(month));
    await user.click(within(region).getByRole('button', { name: 'Tentar novamente' }));

    expect(await within(region).findByText('Mês fechado')).toBeVisible();
  });
});

describe('the reopenings of a month', () => {
  it('shows who reopened it, when, why and the changes made meanwhile', async () => {
    mockMonth(() => reopened({ reopenings: [reopening({ changes: CHANGES })] }));
    const user = userEvent.setup();
    renderRoutes(NOVEMBER);

    const list = await screen.findByRole('list', { name: 'Reaberturas' });
    const entry = within(list).getAllByRole('listitem')[0]!;
    expect(entry).toHaveTextContent('Reaberta após o prazo em 08/12/2026 10:00 por Mara Gestora');
    expect(entry).toHaveTextContent(`Motivo: ${REASON}`);
    expect(entry).toHaveTextContent('Em andamento: fecha de novo em 15/12/2026 10:00.');

    await user.click(within(entry).getByText('3 alterações durante a reabertura'));

    const changes = within(entry).getByRole('list', { name: 'Alterações' });
    const [mark, removal, sent] = within(changes).getAllByRole('listitem');
    expect(mark).toHaveTextContent('Ana Lima');
    expect(mark).toHaveTextContent('Marcação de presença alterada');
    expect(mark).toHaveTextContent('Chamada de 28/11/2026');
    expect(mark).toHaveTextContent('Falta → Presente');
    expect(mark).toHaveTextContent('Caio Treinador, 08/12/2026 11:00');
    expect(removal).toHaveTextContent('Atleta removido da chamada');
    expect(removal).toHaveTextContent('Sistema, 08/12/2026 11:05');
    expect(removal).not.toHaveTextContent('→');
    expect(sent).toHaveTextContent('Justificativa de falta enviada');
    expect(sent).toHaveTextContent('Período: 10/11/2026 a 12/11/2026');
    expect(sent).toHaveTextContent('Aceita');
    expect(sent).not.toHaveTextContent('→');
  });

  it('shows who closed a reopening, and one that expired as ended at its deadline', async () => {
    mockMonth(() =>
      closedWithHistory([
        reopening({
          active: false,
          closedAt: '2026-12-09T18:30:00.000Z',
          closedBy: { userId: 'user-admin', fullName: 'Ana Administradora' },
        }),
        reopening({
          id: '0198c7a0-0000-7000-8000-00000000c002',
          reopenedAt: '2026-12-10T13:00:00.000Z',
          closesAt: '2026-12-17T13:00:00.000Z',
          active: false,
          closedAt: null,
          closedBy: null,
        }),
      ]),
    );
    renderRoutes(NOVEMBER);

    const list = await screen.findByRole('list', { name: 'Reaberturas' });
    const [byHand, expired] = within(list).getAllByRole('listitem');
    expect(byHand).toHaveTextContent('Fechada em 09/12/2026 15:30 por Ana Administradora.');
    expect(expired).toHaveTextContent('Encerrada em 17/12/2026 10:00, no fim do prazo.');
    expect(expired).not.toHaveTextContent('fecha de novo');
    expect(expired).not.toHaveTextContent('Em andamento');
    const region = await status();
    expect(within(region).getByText('Mês fechado')).toBeVisible();
    expect(region).not.toHaveTextContent('fecha de novo');
    expect(within(region).getByRole('button', { name: 'Reabrir mês' })).toBeVisible();
    expect(within(region).queryByRole('button', { name: 'Fechar mês' })).not.toBeInTheDocument();
  });

  it('lists the decisions made after the close', async () => {
    const decided: AttendanceMonthChange = {
      kind: 'justification',
      action: 'attendance_justification.decide',
      at: '2026-12-08T15:00:00.000Z',
      author: { userId: 'user-management', fullName: 'Mara Gestora' },
      athlete: { id: CAIO_ID, fullName: 'Caio Dias' },
      fromDate: '2026-11-10',
      toDate: '2026-11-12',
      before: 'pending',
      after: 'refused',
    };
    mockMonth(() =>
      attendanceMonthView({ month: '2026-11', status: 'closed', decidedAfterClose: [decided] }),
    );
    const user = userEvent.setup();
    renderRoutes(NOVEMBER);

    await user.click(await screen.findByText('1 justificativa decidida após o fechamento'));

    const list = screen.getByRole('list', { name: 'Decididas após o fechamento' });
    expect(list).toHaveTextContent('Caio Dias');
    expect(list).toHaveTextContent('Justificativa de falta avaliada');
    expect(list).toHaveTextContent('Pendente → Recusada');
  });
});

function closedWithHistory(reopenings: AttendanceMonth['reopenings']) {
  return attendanceMonthView({ month: '2026-11', status: 'closed', reopenings });
}

/** `POST …/reopen` and `…/close` answer with `answer()`; every body sent is recorded. */
function mockAction(action: 'reopen' | 'close', answer: () => Response | Promise<Response>) {
  const sent: { month: string; body: unknown }[] = [];
  server.use(
    http.post(`*/api/attendance/months/:month/${action}`, async ({ request, params }) => {
      const text = await request.text();
      sent.push({ month: String(params.month), body: text ? JSON.parse(text) : null });
      return answer();
    }),
  );
  return sent;
}

type User = ReturnType<typeof userEvent.setup>;

async function openDialog(user: User, action: 'Reabrir mês' | 'Fechar mês') {
  await user.click(await screen.findByRole('button', { name: action }));
  return screen.getByRole(action === 'Reabrir mês' ? 'dialog' : 'alertdialog');
}

const reason = (dialog: HTMLElement) => within(dialog).getByLabelText('Motivo');
const confirm = (user: User, dialog: HTMLElement, name: string) =>
  user.click(within(dialog).getByRole('button', { name }));

describe('"Reabrir mês"', () => {
  it('requires a reason of up to 500 characters', async () => {
    mockMonth((month) => closed(month));
    const sent = mockAction('reopen', () => HttpResponse.json(reopened(), { status: 201 }));
    const user = userEvent.setup();
    renderRoutes(NOVEMBER);
    const dialog = await openDialog(user, 'Reabrir mês');
    expect(dialog).toHaveAccessibleName('Reabrir novembro de 2026?');

    await user.type(reason(dialog), '   ');
    await confirm(user, dialog, 'Reabrir');

    expect(reason(dialog)).toHaveAccessibleDescription(/Escreva o motivo\./);
    await user.clear(reason(dialog));
    await user.click(reason(dialog));
    await user.paste('a'.repeat(501));
    await confirm(user, dialog, 'Reabrir');

    expect(reason(dialog)).toHaveAccessibleDescription(/O motivo pode ter até 500 caracteres\./);
    expect(sent).toHaveLength(0);
  });

  it('reopens with the trimmed reason and reads the month and the report again', async () => {
    const { state, asked } = mockMonthState(closed());
    const reports = mockReport();
    const queue = mockQueue(() => []);
    const sent = mockAction('reopen', () => {
      state.view = reopened();
      return HttpResponse.json(state.view, { status: 201 });
    });
    const user = userEvent.setup();
    const { queryClient } = renderRoutes(NOVEMBER);
    const keys = seedOtherViews(queryClient);
    await waitFor(() => expect(reports.asked).toHaveLength(1));
    await waitFor(() => expect(queue.count).toBe(1));
    const dialog = await openDialog(user, 'Reabrir mês');
    await user.type(reason(dialog), `  ${REASON}  `);

    await confirm(user, dialog, 'Reabrir');

    expect(await screen.findByText('Novembro de 2026 foi reaberto.')).toBeVisible();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(sent).toEqual([{ month: '2026-11', body: { reason: REASON } }]);
    expect(await screen.findByText('Mês reaberto')).toBeVisible();
    await waitFor(() => expect(reports.asked).toHaveLength(2));
    await waitFor(() => expect(asked.length).toBeGreaterThan(1));
    await waitFor(() => expect(queue.count).toBe(2));
    for (const key of keys) expect(queryClient.getQueryState(key)?.isInvalidated).toBe(true);
  });

  it.each([
    ['attendance_month_already_reopened', 409, 'Este mês já está reaberto.'],
    ['attendance_month_open', 409, 'Este mês ainda está aberto.'],
  ])('shows the API message on %s and reads the month again', async (code, http_, message) => {
    const { state, asked } = mockMonthState(closed());
    mockAction('reopen', () => {
      state.view = reopened();
      return HttpResponse.json(errorBody(code, message), { status: http_ });
    });
    const user = userEvent.setup();
    renderRoutes(NOVEMBER);
    const dialog = await openDialog(user, 'Reabrir mês');
    await user.type(reason(dialog), REASON);

    await confirm(user, dialog, 'Reabrir');

    expect(await screen.findByText(message)).toBeVisible();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(await screen.findByText('Mês reaberto')).toBeVisible();
    expect(asked.length).toBeGreaterThan(1);
  });

  it('keeps the dialog and the reason to try again after a server error', async () => {
    mockMonth((month) => closed(month));
    mockAction('reopen', () =>
      HttpResponse.json(errorBody('internal_error', 'boom'), { status: 500 }),
    );
    const user = userEvent.setup();
    renderRoutes(NOVEMBER);
    const dialog = await openDialog(user, 'Reabrir mês');
    await user.type(reason(dialog), REASON);

    await confirm(user, dialog, 'Reabrir');

    expect(
      await within(dialog).findByText(
        'Não foi possível reabrir novembro de 2026. Tente novamente.',
      ),
    ).toBeVisible();
    expect(reason(dialog)).toHaveValue(REASON);
    expect(screen.queryByText('boom')).not.toBeInTheDocument();
  });
});

describe('"Fechar mês"', () => {
  it('closes after a confirmation and reads the month and the report again', async () => {
    const { state } = mockMonthState(reopened());
    const reports = mockReport();
    const sent = mockAction('close', () => {
      state.view = closed();
      return new HttpResponse(null, { status: 204 });
    });
    const user = userEvent.setup();
    const { queryClient } = renderRoutes(NOVEMBER);
    const keys = seedOtherViews(queryClient);
    await waitFor(() => expect(reports.asked).toHaveLength(1));
    const dialog = await openDialog(user, 'Fechar mês');
    expect(dialog).toHaveAccessibleName('Fechar novembro de 2026?');
    expect(dialog).toHaveTextContent(
      'A chamada deste mês não poderá mais ser alterada. Justificativas já enviadas ainda podem ser decididas.',
    );

    await confirm(user, dialog, 'Fechar mês');

    expect(await screen.findByText('Novembro de 2026 foi fechado.')).toBeVisible();
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(sent).toEqual([{ month: '2026-11', body: null }]);
    expect(await screen.findByText('Mês fechado')).toBeVisible();
    await waitFor(() => expect(reports.asked).toHaveLength(2));
    for (const key of keys) expect(queryClient.getQueryState(key)?.isInvalidated).toBe(true);
  });

  it('shows the API message on attendance_month_not_reopened and refreshes the month', async () => {
    const { state, asked } = mockMonthState(reopened());
    mockAction('close', () => {
      state.view = closed();
      return HttpResponse.json(
        errorBody('attendance_month_not_reopened', 'Este mês não está reaberto.'),
        { status: 409 },
      );
    });
    const user = userEvent.setup();
    renderRoutes(NOVEMBER);
    const dialog = await openDialog(user, 'Fechar mês');

    await confirm(user, dialog, 'Fechar mês');

    expect(await screen.findByText('Este mês não está reaberto.')).toBeVisible();
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(await screen.findByText('Mês fechado')).toBeVisible();
    expect(asked.length).toBeGreaterThan(1);
  });

  it('keeps the confirmation to try again after a server error', async () => {
    mockMonth(() => reopened());
    mockAction('close', () => HttpResponse.json(errorBody('internal_error', 'x'), { status: 500 }));
    const user = userEvent.setup();
    renderRoutes(NOVEMBER);
    const dialog = await openDialog(user, 'Fechar mês');

    await confirm(user, dialog, 'Fechar mês');

    expect(
      await within(dialog).findByText('Não foi possível fechar novembro de 2026. Tente novamente.'),
    ).toBeVisible();
  });
});

describe('a month dialog closed before the API answered', () => {
  function slow(action: 'reopen' | 'close', answer: () => Response) {
    const { held, release } = holdAnswer();
    const sent = mockAction(action, async () => {
      await held;
      return answer();
    });
    return { sent, release };
  }

  async function reopenAndLeave(user: User, sent: unknown[]) {
    const dialog = await openDialog(user, 'Reabrir mês');
    await user.type(reason(dialog), REASON);
    await confirm(user, dialog, 'Reabrir');
    await waitFor(() => expect(sent).toHaveLength(1));
    await confirm(user, dialog, 'Cancelar');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  }

  it('still shows the reopening and reads the report again', async () => {
    const { state } = mockMonthState(closed());
    const reports = mockReport();
    const { sent, release } = slow('reopen', () => {
      state.view = reopened();
      return HttpResponse.json(state.view, { status: 201 });
    });
    const user = userEvent.setup();
    renderRoutes(NOVEMBER);
    await waitFor(() => expect(reports.asked).toHaveLength(1));
    await reopenAndLeave(user, sent);

    release();

    expect(await screen.findByText('Novembro de 2026 foi reaberto.')).toBeVisible();
    expect(await screen.findByText('Mês reaberto')).toBeVisible();
    await waitFor(() => expect(reports.asked).toHaveLength(2));
  });

  it('shows the failure above the month', async () => {
    mockMonth((month) => closed(month));
    const { sent, release } = slow('reopen', () =>
      HttpResponse.json(errorBody('internal_error', 'boom'), { status: 500 }),
    );
    const user = userEvent.setup();
    renderRoutes(NOVEMBER);
    await reopenAndLeave(user, sent);

    release();

    expect(
      await screen.findByText('Não foi possível reabrir novembro de 2026. Tente novamente.'),
    ).toBeVisible();
  });

  it('shows the failure of a close that was left behind', async () => {
    mockMonth(() => reopened());
    const { sent, release } = slow('close', () =>
      HttpResponse.json(errorBody('internal_error', 'boom'), { status: 500 }),
    );
    const user = userEvent.setup();
    renderRoutes(NOVEMBER);
    const dialog = await openDialog(user, 'Fechar mês');
    await confirm(user, dialog, 'Fechar mês');
    await waitFor(() => expect(sent).toHaveLength(1));
    await confirm(user, dialog, 'Cancelar');

    release();

    expect(
      await screen.findByText('Não foi possível fechar novembro de 2026. Tente novamente.'),
    ).toBeVisible();
  });

  it('leaves the dialog of another month alone, and names the month of the answer', async () => {
    mockMonth((month) => closed(month));
    const message = 'Este mês já está reaberto.';
    const { sent, release } = slow('reopen', () =>
      HttpResponse.json(errorBody('attendance_month_already_reopened', message), { status: 409 }),
    );
    const user = userEvent.setup();
    renderRoutes(NOVEMBER);
    await reopenAndLeave(user, sent);
    await user.click(screen.getByRole('button', { name: 'Mês anterior' }));
    await screen.findByRole('heading', { name: 'Outubro de 2026' });
    const october = await openDialog(user, 'Reabrir mês');
    await user.type(reason(october), 'Outra chamada.');

    release();

    expect(await inToasts().findByText(`Novembro de 2026: ${message}`)).toBeInTheDocument();
    expect(screen.getByRole('dialog')).toHaveAccessibleName('Reabrir outubro de 2026?');
    expect(reason(october)).toHaveValue('Outra chamada.');
  });
});

/** What other screens left in the cache, which a change to a month makes stale. */
function seedOtherViews(queryClient: ReturnType<typeof renderRoutes>['queryClient']) {
  const keys = [
    getApiAthletesByIdAttendanceQueryKey({ path: { id: ATHLETE_ID }, query: { month: '2026-11' } }),
    getApiAssignmentsByIdAttendanceQueryKey({ path: { id: 'assignment-1' } }),
    rollCallQueryKey('user-coach', 'assignment-1'),
  ];
  for (const key of keys) queryClient.setQueryData(key, { seeded: true });
  return keys;
}
