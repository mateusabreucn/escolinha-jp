import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { adminUser, coachUser, mockSession } from '@/test/api-mocks';
import { server } from '@/test/msw-server';
import { renderRoutes } from '@/test/render-routes';
import { readMarks, readRollCall } from './offline-db';
import { queueTaps, storeOpenedRollCall } from './offline-queue';
import {
  ANA,
  DAVI,
  EVENT_ID,
  EVENT_PATH,
  EVENT_SESSION_ID,
  TODAY,
  apiError,
  attendanceEvent,
  comeBackOnline,
  eventSession,
  goOffline,
  mockEventRollCall,
  mockMonth,
  useDeviceClock,
  SESSION_ID,
  applyAll,
  session,
  type SentMark,
} from './test-fixtures';

useDeviceClock();

const TARGET = { kind: 'event', eventId: EVENT_ID, date: TODAY } as const;
const CANCELLED = 'Este evento foi cancelado.';
const DISABLED = 'Este evento não conta na frequência, por isso não tem chamada.';

const row = (name: string) => screen.getByRole('listitem', { name });
const press = (athlete: string, status: string) =>
  userEvent.setup().click(within(row(athlete)).getByRole('button', { name: status }));

/** Opens the event roll call online, then loses the signal and marks Ana. */
async function leaveEventMarkPending() {
  mockEventRollCall();
  renderRoutes(EVENT_PATH);
  await screen.findByRole('listitem', { name: 'Ana Lima' });
  goOffline();
  await press('Ana Lima', 'Presente');
  await waitFor(() => expect(within(row('Ana Lima')).getByText('pendente')).toBeVisible());
  cleanup();
  server.resetHandlers();
}

/** `/auth/me` answers, everything else is without network. */
function onlySession() {
  goOffline();
  server.use(http.get('*/api/auth/me', () => HttpResponse.json(coachUser)));
}

describe('the roll call of an event day', () => {
  it('has the event header and a way back to the event', async () => {
    mockEventRollCall();

    renderRoutes(EVENT_PATH);

    await screen.findByRole('listitem', { name: 'Ana Lima' });
    expect(screen.getByRole('heading', { name: 'Chamada' })).toBeVisible();
    expect(screen.getByText('Copa Goiás')).toBeVisible();
    expect(screen.getByText('Dia 2 de 3')).toBeVisible();
    expect(screen.getByText('Estádio Olímpico, Goiânia, GO')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Voltar ao evento' })).toHaveAttribute(
      'href',
      `/eventos/${EVENT_ID}?aba=chamada`,
    );
  });

  it('keeps marks on the phone without signal and sends them to its own session', async () => {
    const { sessionIds } = mockEventRollCall();
    renderRoutes(EVENT_PATH);
    await screen.findByRole('listitem', { name: 'Ana Lima' });
    goOffline();
    await press('Ana Lima', 'Presente');

    await screen.findByText('Sem internet: as marcações ficam guardadas neste aparelho');
    const [queued] = await readMarks(coachUser.id);
    expect(queued).toMatchObject({ sessionId: EVENT_SESSION_ID, source: TARGET });
    expect(queued).not.toHaveProperty('assignmentId');
    expect(sessionIds).toHaveLength(0);

    server.resetHandlers();
    const online = mockEventRollCall();
    comeBackOnline();

    await screen.findByText('Salvo');
    expect(online.sessionIds).toEqual([EVENT_SESSION_ID]);
    expect(online.batches[0]).toMatchObject([{ athleteId: ANA, status: 'present' }]);
    expect(await readMarks(coachUser.id)).toEqual([]);
  });

  it('reopens without signal from the copy on this phone', async () => {
    await leaveEventMarkPending();
    goOffline();

    renderRoutes(EVENT_PATH);

    const ana = await screen.findByRole('listitem', { name: 'Ana Lima' });
    expect(await within(ana).findByText('pendente')).toBeVisible();
    expect(screen.getByText('Dia 2 de 3')).toBeVisible();
  });

  it('is linked by the pending banner', async () => {
    await leaveEventMarkPending();
    onlySession();

    renderRoutes('/semana');

    expect(
      await screen.findByRole('link', { name: '1 marcação aguardando internet' }),
    ).toHaveAttribute('href', EVENT_PATH);
  });

  it('is linked by the stored roll calls of the session error screen', async () => {
    await leaveEventMarkPending();
    goOffline();

    renderRoutes('/semana');

    expect(
      await screen.findByRole('link', { name: 'Abrir chamada guardada neste aparelho' }),
    ).toHaveAttribute('href', EVENT_PATH);
  });

  it('is neither shown nor sent to another user of the same phone', async () => {
    await leaveEventMarkPending();
    const { sessionIds } = mockEventRollCall({ user: adminUser });

    renderRoutes('/semana');

    await screen.findByRole('heading', { name: 'Minha semana' });
    expect(screen.queryByText(/aguardando internet/)).not.toBeInTheDocument();
    expect(await readRollCall(adminUser.id, TARGET)).toBeUndefined();
    expect(sessionIds).toHaveLength(0);
    expect(await readMarks(coachUser.id)).toHaveLength(1);
  });

  it('sends queued training and event marks each to its own session', async () => {
    const header = {
      title: 'Copa Goiás',
      targetName: 'Dia 2 de 3',
      date: TODAY,
      startTime: null,
      endTime: null,
      locationName: null,
    };
    await storeOpenedRollCall(coachUser.id, eventSession(), header, 0);
    await storeOpenedRollCall(coachUser.id, session(), header, 0);
    await queueTaps(coachUser.id, EVENT_SESSION_ID, [
      { athleteId: ANA, fullName: 'Ana Lima', status: 'present' },
    ]);
    await queueTaps(coachUser.id, SESSION_ID, [
      { athleteId: DAVI, fullName: 'Davi Rocha', status: 'absent' },
    ]);
    const sent: [string, string][] = [];
    mockSession(coachUser);
    server.use(
      http.put('*/api/attendance/sessions/:id/records', async ({ request, params }) => {
        const body = (await request.json()) as { records: SentMark[] };
        for (const mark of body.records) sent.push([String(params.id), mark.athleteId]);
        return applyAll(body.records);
      }),
    );

    renderRoutes('/semana');

    await waitFor(async () => expect(await readMarks(coachUser.id)).toEqual([]));
    expect(sent).toEqual([
      [EVENT_SESSION_ID, ANA],
      [SESSION_ID, DAVI],
    ]);
  });

  it.each([
    ['event_attendance_disabled', DISABLED],
    ['event_cancelled', CANCELLED],
  ])('moves the marks to "não enviadas" with the reason on 409 %s', async (code, message) => {
    await leaveEventMarkPending();
    mockEventRollCall({ marks: () => apiError(409, code, message) });
    server.use(
      http.post('*/api/events/:id/attendance/:date', () => apiError(409, code, message)),
      http.get('*/api/events/:id/attendance/:date', () => HttpResponse.json(eventSession())),
    );

    renderRoutes(EVENT_PATH);

    const notSent = await screen.findByRole('region', { name: 'Não enviadas' });
    await waitFor(() => expect(within(notSent).getByText(message)).toBeVisible());
    expect(within(notSent).getByText('Ana Lima: Presente')).toBeVisible();
    expect(await readMarks(coachUser.id)).toMatchObject([{ state: 'failed', reason: message }]);
    expect(screen.getByRole('link', { name: '1 marcação não enviada' })).toHaveAttribute(
      'href',
      EVENT_PATH,
    );
  });

  it.each([
    ['event_attendance_disabled', DISABLED],
    ['event_cancelled', CANCELLED],
  ])('still shows its marks, locked, after %s', async (code, message) => {
    mockSession(coachUser);
    mockMonth();
    server.use(
      http.post('*/api/events/:id/attendance/:date', () => apiError(409, code, message)),
      http.get('*/api/events/:id/attendance/:date', () => HttpResponse.json(eventSession())),
      http.get('*/api/events/:id', () => HttpResponse.json(attendanceEvent)),
    );

    renderRoutes(EVENT_PATH);

    await screen.findByRole('listitem', { name: 'Bruno Souza' });
    expect(screen.getByRole('alert')).toHaveTextContent(message);
    expect(within(row('Ana Lima')).getByRole('button', { name: 'Presente' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Marcar todos presentes' })).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Incluir atleta' })).not.toBeInTheDocument();
    // A read-only look is not kept: nothing to tap on without signal later.
    expect(await readRollCall(coachUser.id, TARGET)).toBeUndefined();
  });

  it('locks the open screen once a batch is refused because the event changed', async () => {
    mockEventRollCall({ marks: () => apiError(409, 'event_cancelled', CANCELLED) });
    renderRoutes(EVENT_PATH);
    await screen.findByRole('listitem', { name: 'Ana Lima' });
    server.use(
      http.post('*/api/events/:id/attendance/:date', () =>
        apiError(409, 'event_cancelled', CANCELLED),
      ),
      http.get('*/api/events/:id/attendance/:date', () => HttpResponse.json(eventSession())),
    );

    await press('Ana Lima', 'Presente');

    await waitFor(() =>
      expect(within(row('Ana Lima')).getByRole('button', { name: 'Presente' })).toBeDisabled(),
    );
    expect(await screen.findByRole('region', { name: 'Não enviadas' })).toHaveTextContent(
      CANCELLED,
    );
  });

  it('shows only the refusal when the day was never opened', async () => {
    mockSession(coachUser);
    server.use(
      http.post('*/api/events/:id/attendance/:date', () =>
        apiError(409, 'event_cancelled', CANCELLED),
      ),
      http.get('*/api/events/:id/attendance/:date', () =>
        apiError(404, 'attendance_not_open', 'A chamada deste dia ainda não foi aberta.'),
      ),
      http.get('*/api/events/:id', () => HttpResponse.json(attendanceEvent)),
    );

    renderRoutes(EVENT_PATH);

    expect(await screen.findByRole('alert')).toHaveTextContent(CANCELLED);
    expect(screen.queryByRole('list', { name: 'Atletas da chamada' })).not.toBeInTheDocument();
  });

  it.each([
    [404, 'event_not_found'],
    [403, 'forbidden'],
  ])('forgets the stored list on %i %s and keeps the marks', async (status, code) => {
    await leaveEventMarkPending();
    mockSession(coachUser);
    server.use(
      http.post('*/api/events/:id/attendance/:date', () => apiError(status, code, 'Sem acesso.')),
      http.put('*/api/attendance/sessions/:id/records', () => HttpResponse.error()),
    );

    renderRoutes(EVENT_PATH);

    expect(await screen.findByText('Sem acesso.')).toBeVisible();
    expect(screen.getByRole('region', { name: 'Não enviadas' })).toHaveTextContent('Ana Lima');
    await waitFor(async () => expect(await readRollCall(coachUser.id, TARGET)).toBeUndefined());
    expect(await readMarks(coachUser.id)).toHaveLength(1);
  });
});
