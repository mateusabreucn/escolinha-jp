import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { inList } from '@/test/select';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';
import { useFixedWeek } from '@/features/trainings/assignment-fixtures';
import {
  athleteWeek,
  athleteWeekItem,
  mockAthleteWeek,
} from '@/features/trainings/feedback-fixtures';
import { errorBody, mockSession } from '@/test/api-mocks';
import { server } from '@/test/msw-server';
import { inToasts, renderRoutes } from '@/test/render-routes';
import {
  EVENT_ID,
  OPEN_EVENT_ID,
  PARTICIPATION_ID,
  agendaEvent,
  athleteNotices,
  mockAgenda,
  mockNotices,
  noticeEvent,
  openEvent,
} from './agenda-fixtures';
import { MARIA_ID, PEDRO_ID, derivedUser, maria, mockAthletes, pedro } from './test-fixtures';

useFixedWeek();

beforeEach(() => {
  localStorage.clear();
  mockAthletes([maria]);
  mockSession(derivedUser([maria]));
});

const PATH = `/minha-area/${MARIA_ID}?aba=agenda`;
const agendaTab = () => screen.findByRole('tab', { name: /^Agenda/ });
const day = (name: string) => screen.findByRole('region', { name });
const notices = () => screen.findByRole('region', { name: 'Convocações e avisos' });

describe('Minha área, aba Agenda', () => {
  it('keeps the old ?aba=treinos link working, with its week', async () => {
    const urls = mockAgenda(() => []);
    const { router } = renderRoutes(`/minha-area/${MARIA_ID}?aba=treinos&week=2026-W50`);

    expect(await agendaTab()).toHaveAttribute('aria-selected', 'true');
    expect(await screen.findByText('07/12/2026 a 13/12/2026')).toBeInTheDocument();
    expect(router.state.location.search).toBe('?aba=agenda&week=2026-W50');
    await waitFor(() => expect(urls[0]?.searchParams.get('from')).toBe('2026-12-07'));
    expect(urls[0]?.searchParams.get('to')).toBe('2026-12-13');
  });

  it('lists trainings and events of the week under their days', async () => {
    mockAthleteWeek((id, week) => athleteWeek(id, [athleteWeekItem()], week));
    mockAgenda(() => [
      agendaEvent({
        isNew: true,
        requiresTravelAuthorization: true,
        authorization: { status: 'missing', overdue: false },
      }),
      agendaEvent({
        id: OPEN_EVENT_ID,
        title: 'Reunião de pais',
        type: 'meeting',
        cancelledAt: '2026-12-01T12:00:00.000Z',
        participation: { id: 'p2', origin: 'joined', rsvp: 'yes' },
      }),
    ]);

    renderRoutes(PATH);

    const wednesday = await day('quarta-feira, 02/12');
    expect(wednesday).toHaveTextContent('Velocidade e saída');
    const friday = await day('sexta-feira, 04/12');
    const card = within(friday).getByRole('link', { name: /Copa Goiás/ });
    expect(card).toHaveAttribute('href', `/eventos/${EVENT_ID}`);
    expect(card).toHaveTextContent('04/12/2026, 08:00 às 12:00');
    expect(card).toHaveTextContent('Competição');
    expect(card).toHaveTextContent('Sem resposta');
    expect(card).toHaveTextContent('Autorização de viagem: Não enviada');
    expect(card).toHaveTextContent('Nova');
    const cancelled = within(friday).getByRole('link', { name: /Reunião de pais/ });
    expect(cancelled).toHaveTextContent('Cancelado');
    expect(cancelled).toHaveTextContent('Vou');
    expect(cancelled).not.toHaveTextContent('Nova');
  });

  it('shows an event that started before the week on its Monday', async () => {
    mockAgenda(() => [
      agendaEvent({ startsAt: '2026-11-28T11:00:00.000Z', endsAt: '2026-12-01T15:00:00.000Z' }),
    ]);
    renderRoutes(PATH);
    expect(await day('segunda-feira, 30/11')).toHaveTextContent('Copa Goiás');
  });

  it('says when the week has nothing', async () => {
    renderRoutes(PATH);
    expect(await screen.findByText('Nada na agenda desta semana.')).toBeVisible();
  });

  it('keeps the trainings and offers to try again when the events cannot be read', async () => {
    mockAthleteWeek((id, week) => athleteWeek(id, [athleteWeekItem()], week));
    server.use(
      http.get('*/api/athletes/:id/events', () =>
        HttpResponse.json(errorBody('internal', 'x'), { status: 500 }),
      ),
    );
    renderRoutes(PATH);
    expect(await screen.findByText('Não foi possível carregar os eventos.')).toBeVisible();
    expect(await day('quarta-feira, 02/12')).toHaveTextContent('Velocidade e saída');
    expect(screen.getByRole('button', { name: 'Tentar novamente' })).toBeVisible();
  });

  it('joins an open event with "Participar"', async () => {
    let joined = false;
    const bodies: unknown[] = [];
    let seen = 0;
    mockAgenda(() => [
      openEvent(
        joined
          ? {
              participation: { id: PARTICIPATION_ID, origin: 'joined', rsvp: 'yes' },
              canJoin: false,
              canAnswer: true,
            }
          : {},
      ),
    ]);
    server.use(
      http.post('*/api/events/:id/join', async ({ request }) => {
        bodies.push(await request.json());
        joined = true;
        return HttpResponse.json(
          {
            id: PARTICIPATION_ID,
            eventId: OPEN_EVENT_ID,
            athleteId: MARIA_ID,
            origin: 'joined',
            rsvp: 'yes',
            rsvpAt: null,
          },
          { status: 201 },
        );
      }),
      http.post('*/api/events/:id/seen', () => {
        seen += 1;
        return new HttpResponse(null, { status: 204 });
      }),
    );
    renderRoutes(PATH);

    await userEvent.click(
      await screen.findByRole('button', { name: 'Participar de Festival aberto' }),
    );

    await waitFor(() => expect(screen.queryByRole('button', { name: /^Participar/ })).toBeNull());
    expect(bodies).toEqual([{ athleteId: MARIA_ID }]);
    expect(screen.getByRole('link', { name: /Festival aberto/ })).toHaveTextContent('Vou');
    // Whoever just joined is not told it is new.
    expect(seen).toBe(1);
  });

  it('shows why joining was refused', async () => {
    mockAgenda(() => [openEvent()]);
    server.use(
      http.post('*/api/events/:id/join', () =>
        HttpResponse.json(errorBody('event_started', 'O evento já começou.'), { status: 409 }),
      ),
    );
    renderRoutes(PATH);
    await userEvent.click(await screen.findByRole('button', { name: /^Participar/ }));
    expect(await inToasts().findByRole('alert')).toHaveTextContent('O evento já começou.');
  });

  it('gathers the notices of each event in "Convocações e avisos"', async () => {
    const copa = noticeEvent({ requiresTravelAuthorization: true });
    const party = noticeEvent({
      id: OPEN_EVENT_ID,
      title: 'Festa',
      startsAt: '2026-12-02T21:00:00.000Z',
      endsAt: '2026-12-02T23:00:00.000Z',
    });
    mockNotices(() => [
      athleteNotices({
        actions: [
          { kind: 'rsvp', participationId: PARTICIPATION_ID, event: copa },
          { kind: 'travel_authorization', participationId: PARTICIPATION_ID, event: copa },
        ],
        unseen: [{ participationId: PARTICIPATION_ID, event: copa }],
        today: [{ participationId: 'p2', rsvp: 'yes', event: party }],
      }),
    ]);
    renderRoutes(PATH);

    const items = within(await notices()).getAllByRole('link');
    expect(items).toHaveLength(2);
    // Today comes first.
    expect(items[0]).toHaveTextContent('Festa');
    expect(items[0]).toHaveTextContent('Hoje');
    expect(items[1]).toHaveAttribute('href', `/eventos/${EVENT_ID}`);
    expect(items[1]).toHaveTextContent('Nova convocação');
    expect(items[1]).toHaveTextContent('Responda: Vou ou Não vou');
    // The athlete's own login cannot send it, so the text does not ask them to.
    expect(items[1]).toHaveTextContent(
      'Falta a autorização de viagem. Quem envia é um responsável.',
    );
  });

  it('has no notices block when nothing waits', async () => {
    mockNotices(() => [athleteNotices()]);
    renderRoutes(PATH);
    await screen.findByText('Nada na agenda desta semana.');
    expect(screen.queryByRole('region', { name: 'Convocações e avisos' })).toBeNull();
  });

  it('badges the tab with actions, new convocations and training news', async () => {
    const event = noticeEvent();
    mockAthleteWeek((id, week) => athleteWeek(id, [athleteWeekItem({ seen: false })], week));
    mockNotices(() => [
      athleteNotices({
        actions: [{ kind: 'rsvp', participationId: PARTICIPATION_ID, event }],
        unseen: [{ participationId: PARTICIPATION_ID, event }],
      }),
    ]);
    // Even from another tab.
    renderRoutes(`/minha-area/${MARIA_ID}?aba=dados`);
    await waitFor(async () => expect(await agendaTab()).toHaveAccessibleName('Agenda 3 novidades'));
  });

  it('counts event news of another area on the area switcher', async () => {
    mockAthletes([maria, pedro]);
    mockSession(derivedUser([maria, pedro]));
    const event = noticeEvent();
    mockNotices(() => [
      athleteNotices({
        athleteId: PEDRO_ID,
        unseen: [{ participationId: PARTICIPATION_ID, event }],
      }),
    ]);
    renderRoutes(PATH);
    await inList(userEvent.setup(), await screen.findByRole('combobox', { name: 'Área' }), (list) =>
      within(list).findByRole('option', { name: 'Área de Pedro (1 novidade)' }),
    );
  });
});
