import {
  getApiAssignmentsByIdAttendanceQueryKey,
  getApiAthletesByIdAttendanceQueryKey,
} from '@escolinha/api-client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { describe, expect, it } from 'vitest';
import { errorBody } from '@/test/api-mocks';
import { server } from '@/test/msw-server';
import {
  ATHLETE_ID,
  JUSTIFICATION_ID,
  holdAnswer,
  justification,
  mockQueue,
} from './justification-fixtures';
import { JustificationQueue } from './justification-queue';
import { rollCallQueryKey } from './query-keys';

const ANA = justification({
  athlete: { id: ATHLETE_ID, fullName: 'Ana Lima' },
  reason: 'Febre desde ontem.',
  canDecide: true,
  file: { originalName: 'atestado.pdf', mimeType: 'application/pdf', sizeBytes: 2048 },
});
const DAVI = justification({
  id: '0198c7a0-0000-7000-8000-00000000f009',
  athlete: { id: '0198c7a0-0000-7000-8000-000000000004', fullName: 'Davi Rocha' },
  fromDate: '2026-12-07',
  toDate: '2026-12-08',
  reason: 'Competição escolar.',
  canDecide: true,
});

const MONTH_KEY = getApiAthletesByIdAttendanceQueryKey({
  path: { id: ATHLETE_ID },
  query: { month: '2026-12' },
});
const ROLL_CALL_KEY = rollCallQueryKey('user-coach', 'assignment-1');
/** The "Chamada" section of a scheduled training (`features/trainings/roll-call-section.tsx`). */
const ASSIGNMENT_ROLL_CALL_KEY = getApiAssignmentsByIdAttendanceQueryKey({
  path: { id: 'assignment-1' },
});

/** The queue on its own; `/frequencia` mounts it in its "Justificativas" tab. */
function renderQueue() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  // What the athlete's month and the roll call left in the cache.
  queryClient.setQueryData(MONTH_KEY, { seeded: true });
  queryClient.setQueryData(ROLL_CALL_KEY, 'session-1');
  queryClient.setQueryData(ASSIGNMENT_ROLL_CALL_KEY, { seeded: true });
  const router = createMemoryRouter([{ path: '/', element: <JustificationQueue /> }]);
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { queryClient };
}

/** `POST …/decision` answers 200 and takes the item out of `pending`. */
function mockDecision(pending: Set<string>) {
  const sent: { id: string; body: unknown }[] = [];
  server.use(
    http.post('*/api/attendance/justifications/:id/decision', async ({ request, params }) => {
      const body = await request.json();
      sent.push({ id: String(params.id), body });
      pending.delete(String(params.id));
      return HttpResponse.json(justification({ id: String(params.id), status: 'accepted' }));
    }),
  );
  return sent;
}

function mockPending() {
  const pending = new Set([ANA.id, DAVI.id]);
  const calls = mockQueue(() => [ANA, DAVI].filter((one) => pending.has(one.id)));
  return { pending, calls };
}

const item = (name: string) => screen.findByRole('listitem', { name });

async function open(user: ReturnType<typeof userEvent.setup>, name: string, action: string) {
  await user.click(
    within(await item(name)).getByRole('button', { name: new RegExp(`^${action}`) }),
  );
  return screen.getByRole('dialog');
}

describe('the decider queue', () => {
  it('shows each pending item with athlete, period, reason, attachment and both decisions', async () => {
    mockPending();
    renderQueue();

    const ana = await item('Ana Lima');
    expect(ana).toHaveTextContent('02/12/2026');
    expect(ana).toHaveTextContent('Febre desde ontem.');
    expect(ana).toHaveTextContent('Joana Souza');
    expect(
      within(ana).getByRole('link', { name: 'Abrir atestado.pdf (abre em uma nova aba)' }),
    ).toHaveAttribute(
      'href',
      expect.stringContaining(`/api/attendance/justifications/${JUSTIFICATION_ID}/file`),
    );
    expect(within(ana).getByRole('link', { name: 'Ana Lima' })).toHaveAttribute(
      'href',
      `/atletas/${ATHLETE_ID}?aba=frequencia`,
    );
    for (const button of within(ana).getAllByRole('button')) {
      expect(button).toHaveClass('min-h-11');
    }
    expect(within(ana).getByRole('button', { name: /^Aceitar/ })).toBeVisible();
    expect(within(ana).getByRole('button', { name: /^Recusar/ })).toBeVisible();
    expect(await item('Davi Rocha')).toHaveTextContent('07/12/2026 a 08/12/2026');
  });

  it('accepts without a note; the item leaves the queue', async () => {
    const { pending } = mockPending();
    const sent = mockDecision(pending);
    const user = userEvent.setup();
    renderQueue();
    const dialog = await open(user, 'Ana Lima', 'Aceitar');
    expect(dialog).toHaveAccessibleName('Aceitar a justificativa de Ana Lima?');

    await user.click(within(dialog).getByRole('button', { name: 'Aceitar' }));

    expect(await screen.findByText('Justificativa aceita.')).toBeVisible();
    await waitFor(() =>
      expect(screen.queryByRole('listitem', { name: 'Ana Lima' })).not.toBeInTheDocument(),
    );
    expect(await item('Davi Rocha')).toBeVisible();
    expect(sent).toEqual([{ id: ANA.id, body: { decision: 'accepted' } }]);
  });

  it('refuses with the optional note', async () => {
    const { pending } = mockPending();
    const sent = mockDecision(pending);
    const user = userEvent.setup();
    renderQueue();
    const dialog = await open(user, 'Davi Rocha', 'Recusar');
    await user.type(within(dialog).getByLabelText('Observação (opcional)'), '  Faltou o aviso.  ');

    await user.click(within(dialog).getByRole('button', { name: 'Recusar' }));

    expect(await screen.findByText('Justificativa recusada.')).toBeVisible();
    expect(sent).toEqual([{ id: DAVI.id, body: { decision: 'refused', note: 'Faltou o aviso.' } }]);
  });

  it('refuses a note longer than 500 characters before calling the API', async () => {
    const { pending } = mockPending();
    const sent = mockDecision(pending);
    const user = userEvent.setup();
    renderQueue();
    const dialog = await open(user, 'Ana Lima', 'Recusar');
    await user.click(within(dialog).getByLabelText('Observação (opcional)'));
    await user.paste('a'.repeat(501));

    await user.click(within(dialog).getByRole('button', { name: 'Recusar' }));

    expect(within(dialog).getByLabelText('Observação (opcional)')).toHaveAccessibleDescription(
      'A observação pode ter até 500 caracteres.',
    );
    expect(sent).toHaveLength(0);
  });

  it('reads the athlete month and the roll call again after deciding', async () => {
    const { pending } = mockPending();
    mockDecision(pending);
    const user = userEvent.setup();
    const { queryClient } = renderQueue();
    const dialog = await open(user, 'Ana Lima', 'Aceitar');
    expect(queryClient.getQueryState(MONTH_KEY)?.isInvalidated).toBe(false);
    expect(queryClient.getQueryState(ROLL_CALL_KEY)?.isInvalidated).toBe(false);

    await user.click(within(dialog).getByRole('button', { name: 'Aceitar' }));

    await waitFor(() => expect(queryClient.getQueryState(MONTH_KEY)?.isInvalidated).toBe(true));
    expect(queryClient.getQueryState(ROLL_CALL_KEY)?.isInvalidated).toBe(true);
    expect(queryClient.getQueryState(ASSIGNMENT_ROLL_CALL_KEY)?.isInvalidated).toBe(true);
  });

  it('takes the decided item out at once, before the queue is read again', async () => {
    const { pending } = mockPending();
    mockDecision(pending);
    const user = userEvent.setup();
    renderQueue();
    const dialog = await open(user, 'Ana Lima', 'Aceitar');
    // From now on the queue never answers: only the local removal can take the item out.
    server.use(http.get('*/api/attendance/justifications', () => new Promise(() => {})));

    await user.click(within(dialog).getByRole('button', { name: 'Aceitar' }));

    await waitFor(() =>
      expect(screen.queryByRole('listitem', { name: 'Ana Lima' })).not.toBeInTheDocument(),
    );
    expect(await item('Davi Rocha')).toBeVisible();
  });

  it.each([
    [409, 'justification_cancelled', 'Esta justificativa foi cancelada.'],
    [404, 'justification_not_found', 'Justificativa não encontrada.'],
    [409, 'attendance_month_closed', 'A frequência de outubro de 2026 está fechada.'],
  ])('says why on %i %s and reads the queue again', async (status, code, message) => {
    const { pending, calls } = mockPending();
    server.use(
      http.post('*/api/attendance/justifications/:id/decision', () => {
        pending.delete(ANA.id);
        return HttpResponse.json(errorBody(code, message), { status });
      }),
    );
    const user = userEvent.setup();
    renderQueue();
    const dialog = await open(user, 'Ana Lima', 'Aceitar');
    const before = calls.count;

    await user.click(within(dialog).getByRole('button', { name: 'Aceitar' }));

    expect(await screen.findByText(message)).toBeVisible();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await waitFor(() => expect(calls.count).toBeGreaterThan(before));
  });

  it('keeps the dialog open to try again on a server error, and the item stays', async () => {
    mockPending();
    server.use(
      http.post('*/api/attendance/justifications/:id/decision', () =>
        HttpResponse.json(errorBody('internal_error', 'boom'), { status: 500 }),
      ),
    );
    const user = userEvent.setup();
    renderQueue();
    const dialog = await open(user, 'Ana Lima', 'Aceitar');

    await user.click(within(dialog).getByRole('button', { name: 'Aceitar' }));

    expect(
      await within(dialog).findByText('Não foi possível salvar a decisão. Tente novamente.'),
    ).toBeVisible();
    expect(within(dialog).queryByText('boom')).not.toBeInTheDocument();
    expect(screen.getByRole('listitem', { name: 'Ana Lima' })).toBeInTheDocument();
  });

  it('offers neither decision on an item the viewer cannot decide', async () => {
    mockQueue(() => [{ ...ANA, canDecide: false }, DAVI]);
    renderQueue();

    const ana = await item('Ana Lima');
    expect(within(ana).queryByRole('button')).not.toBeInTheDocument();
    expect(within(ana).getByRole('link', { name: 'Ana Lima' })).toBeVisible();
    expect(within(await item('Davi Rocha')).getAllByRole('button')).toHaveLength(2);
  });

  it('has a loading state', () => {
    server.use(http.get('*/api/attendance/justifications', () => new Promise(() => {})));
    renderQueue();

    expect(screen.getByText('Carregando…')).toBeVisible();
  });

  it('has an empty state', async () => {
    mockQueue(() => []);
    renderQueue();

    expect(await screen.findByText('Nenhuma justificativa pendente.')).toBeVisible();
  });

  it('offers to try again after an error', async () => {
    server.use(
      http.get('*/api/attendance/justifications', () =>
        HttpResponse.json(errorBody('internal_error', 'boom'), { status: 500 }),
      ),
    );
    const user = userEvent.setup();
    renderQueue();
    expect(
      await screen.findByText('Não foi possível carregar as justificativas pendentes.'),
    ).toBeVisible();

    mockPending();
    await user.click(screen.getByRole('button', { name: 'Tentar novamente' }));

    expect(await item('Ana Lima')).toBeVisible();
  });

  it.each([403, 404])('shows a denied state when the API answers %i', async (status) => {
    server.use(
      http.get('*/api/attendance/justifications', () =>
        HttpResponse.json(errorBody(status === 403 ? 'forbidden' : 'not_found', 'x'), { status }),
      ),
    );
    renderQueue();

    expect(await screen.findByText('Você não tem permissão para ver isto.')).toBeVisible();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});

describe('a decision dialog closed before the API answered', () => {
  /** Every decision waits for `release()`, then answers with `answer` (200 by default). */
  function mockSlowDecision(pending: Set<string>, answer?: () => Response) {
    const { held, release } = holdAnswer();
    const asked: string[] = [];
    server.use(
      http.post('*/api/attendance/justifications/:id/decision', async ({ params }) => {
        asked.push(String(params.id));
        await held;
        pending.delete(String(params.id));
        return answer?.() ?? HttpResponse.json(justification({ id: String(params.id) }));
      }),
    );
    return { asked, release };
  }

  /** Sends "Aceitar" for Ana and leaves the dialog while the request is still out. */
  async function acceptAndLeave(
    user: ReturnType<typeof userEvent.setup>,
    asked: string[],
    leave: 'Cancelar' | 'Escape' = 'Cancelar',
  ) {
    const dialog = await open(user, 'Ana Lima', 'Aceitar');
    await user.click(within(dialog).getByRole('button', { name: 'Aceitar' }));
    await waitFor(() => expect(asked).toHaveLength(1));
    if (leave === 'Escape') await user.keyboard('{Escape}');
    else await user.click(within(dialog).getByRole('button', { name: 'Cancelar' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  }

  const gone = (name: string) =>
    waitFor(() => expect(screen.queryByRole('listitem', { name })).not.toBeInTheDocument());

  it.each(['Cancelar', 'Escape'] as const)(
    'closed with %s: the item still leaves and the month and roll call are read again',
    async (leave) => {
      const { pending } = mockPending();
      const { asked, release } = mockSlowDecision(pending);
      const user = userEvent.setup();
      const { queryClient } = renderQueue();
      await acceptAndLeave(user, asked, leave);
      expect(queryClient.getQueryState(MONTH_KEY)?.isInvalidated).toBe(false);

      release();

      expect(await screen.findByText('Justificativa aceita.')).toBeVisible();
      await gone('Ana Lima');
      expect(queryClient.getQueryState(MONTH_KEY)?.isInvalidated).toBe(true);
      expect(queryClient.getQueryState(ROLL_CALL_KEY)?.isInvalidated).toBe(true);
    },
  );

  it('says why an out-of-date decision was refused and reads the queue again', async () => {
    const { pending, calls } = mockPending();
    const message = 'Esta justificativa foi cancelada.';
    const { asked, release } = mockSlowDecision(pending, () =>
      HttpResponse.json(errorBody('justification_cancelled', message), { status: 409 }),
    );
    const user = userEvent.setup();
    renderQueue();
    await acceptAndLeave(user, asked);
    const before = calls.count;

    release();

    expect(await screen.findByText(message)).toBeVisible();
    await gone('Ana Lima');
    expect(calls.count).toBeGreaterThan(before);
  });

  const serverError = () => HttpResponse.json(errorBody('internal_error', 'boom'), { status: 500 });
  const notSaved = (who: string) =>
    `A decisão sobre a justificativa de ${who} não foi salva. Tente novamente.`;
  const ANA_NOT_SAVED = notSaved('Ana Lima (02/12/2026)');

  it.each([
    ['a server error', serverError],
    ['no network', () => HttpResponse.error()],
  ])('says whose decision was not saved on %s that arrives late', async (_what, answer) => {
    const { pending } = mockPending();
    const { asked, release } = mockSlowDecision(pending, answer);
    const user = userEvent.setup();
    renderQueue();
    await acceptAndLeave(user, asked);

    release();

    expect(await screen.findByRole('alert')).toHaveTextContent(ANA_NOT_SAVED);
    expect(screen.queryByText('boom')).not.toBeInTheDocument();
    expect(screen.getByRole('listitem', { name: 'Ana Lima' })).toBeInTheDocument();
  });

  it('names both days of a longer period', async () => {
    const { pending } = mockPending();
    const { asked, release } = mockSlowDecision(pending, serverError);
    const user = userEvent.setup();
    renderQueue();
    const dialog = await open(user, 'Davi Rocha', 'Recusar');
    await user.click(within(dialog).getByRole('button', { name: 'Recusar' }));
    await waitFor(() => expect(asked).toHaveLength(1));
    await user.keyboard('{Escape}');

    release();

    expect(await screen.findByRole('alert')).toHaveTextContent(
      notSaved('Davi Rocha (07/12/2026 a 08/12/2026)'),
    );
  });

  it('does not write a late failure into the dialog of another item, nor close it', async () => {
    const { pending } = mockPending();
    const { asked, release } = mockSlowDecision(pending, serverError);
    const user = userEvent.setup();
    renderQueue();
    await acceptAndLeave(user, asked);
    const other = await open(user, 'Davi Rocha', 'Recusar');
    await user.type(within(other).getByLabelText('Observação (opcional)'), 'Sem comprovante.');

    release();

    expect(await screen.findByText(ANA_NOT_SAVED)).toBeInTheDocument();
    expect(screen.getByRole('dialog')).toBe(other);
    expect(within(other).queryByRole('alert')).not.toBeInTheDocument();
    expect(within(other).getByLabelText('Observação (opcional)')).toHaveValue('Sem comprovante.');
    expect(within(other).getByRole('button', { name: 'Recusar' })).toBeEnabled();
  });

  it('clears the message when the next decision is started', async () => {
    const { pending } = mockPending();
    const { asked, release } = mockSlowDecision(pending, serverError);
    const user = userEvent.setup();
    renderQueue();
    await acceptAndLeave(user, asked);
    release();
    expect(await screen.findByText(ANA_NOT_SAVED)).toBeVisible();

    await open(user, 'Davi Rocha', 'Aceitar');

    expect(screen.queryByText(ANA_NOT_SAVED)).not.toBeInTheDocument();
  });

  it('leaves the dialog of another item alone, with what was typed in it', async () => {
    const { pending } = mockPending();
    const { asked, release } = mockSlowDecision(pending);
    const user = userEvent.setup();
    renderQueue();
    await acceptAndLeave(user, asked);
    const other = await open(user, 'Davi Rocha', 'Recusar');
    await user.type(within(other).getByLabelText('Observação (opcional)'), 'Sem comprovante.');

    release();

    await gone('Ana Lima');
    expect(screen.getByRole('dialog')).toHaveAccessibleName(
      'Recusar a justificativa de Davi Rocha?',
    );
    expect(within(other).getByLabelText('Observação (opcional)')).toHaveValue('Sem comprovante.');
    expect(within(other).getByRole('button', { name: 'Recusar' })).toBeEnabled();
    expect(screen.getByRole('listitem', { name: 'Davi Rocha', hidden: true })).toBeInTheDocument();
    expect(asked).toEqual([ANA.id]);
  });

  it('closes a dialog opened again for the item that has just been decided', async () => {
    const { pending } = mockPending();
    const { asked, release } = mockSlowDecision(pending);
    const user = userEvent.setup();
    renderQueue();
    await acceptAndLeave(user, asked);
    await open(user, 'Ana Lima', 'Recusar');

    release();

    await gone('Ana Lima');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(asked).toEqual([ANA.id]);
  });
});
