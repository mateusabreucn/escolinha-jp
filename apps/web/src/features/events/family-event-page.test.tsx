import type { CurrentUserWithContexts } from '@escolinha/api-client';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  EVENT_ID,
  PARTICIPATION_ID,
  agendaEvent,
  athleteNotices,
  familyView,
  mockAgenda,
  mockNotices,
  ownAthlete,
} from '@/features/my-area/agenda-fixtures';
import {
  MARIA_ID,
  PEDRO_ID,
  derivedUser,
  maria,
  mockAthletes,
  pedro,
} from '@/features/my-area/test-fixtures';
import { useFixedWeek } from '@/features/trainings/assignment-fixtures';
import { errorBody, mockSession, mockSessionStartedByLogin } from '@/test/api-mocks';
import { server } from '@/test/msw-server';
import { inToasts, renderRoutes } from '@/test/render-routes';
import { coachView, mockCategories } from './test-fixtures';

useFixedWeek();

beforeEach(() => {
  localStorage.clear();
  mockAthletes([maria, pedro]);
  mockCategories();
});

const PATH = `/eventos/${EVENT_ID}`;

const mockDetail = (event: () => object) =>
  server.use(http.get('*/api/events/:id', () => HttpResponse.json(event())));

const athleteSection = (name = 'Maria Souza') => screen.findByRole('group', { name });
const heading = () => screen.findByRole('heading', { level: 1, name: 'Copa Goiás' });

describe('family event page', () => {
  it('shows the event, the answers and "Adicionar ao Google Agenda"', async () => {
    mockSession(derivedUser([maria]));
    mockDetail(() => familyView());
    renderRoutes(PATH);

    await heading();
    expect(screen.getByText('04/12/2026, 08:00 às 12:00')).toBeVisible();
    expect(screen.getByText('Estádio Olímpico, Goiânia, GO')).toBeVisible();
    expect(screen.getByText('Levar uniforme.')).toBeVisible();
    const section = await athleteSection();
    expect(section).toHaveTextContent('Sem resposta');
    expect(within(section).getByRole('button', { name: 'Vou' })).toBeEnabled();
    expect(within(section).getByRole('button', { name: 'Não vou' })).toBeEnabled();
    const google = screen.getByRole('link', { name: /Adicionar ao Google Agenda/ });
    const url = new URL(google.getAttribute('href')!);
    expect(url.searchParams.get('details')).toBe(`${window.location.origin}${PATH}`);
    expect(screen.queryByRole('tablist')).toBeNull();
    expect(screen.queryByText('Você não tem permissão para ver isto.')).toBeNull();
    expect(screen.getByRole('link', { name: 'Voltar à agenda' })).toHaveAttribute(
      'href',
      `/minha-area/${MARIA_ID}?aba=agenda`,
    );
    expect(screen.queryByRole('link', { name: 'Voltar aos eventos' })).toBeNull();
  });

  it('goes back to the area of the athlete who is in the event', async () => {
    mockSession(derivedUser([maria, pedro]));
    mockDetail(() =>
      familyView({ athletes: [ownAthlete({ athleteId: PEDRO_ID, name: 'Pedro' })] }),
    );
    renderRoutes(PATH);
    await heading();
    expect(screen.getByRole('link', { name: 'Voltar à agenda' })).toHaveAttribute(
      'href',
      `/minha-area/${PEDRO_ID}?aba=agenda`,
    );
  });

  it('offers the authorization template when the event asks for one', async () => {
    mockSession(derivedUser([maria]));
    mockDetail(() => familyView({ requiresTravelAuthorization: true, templateAvailable: true }));
    renderRoutes(PATH);
    expect(
      await screen.findByRole('link', { name: /Baixar modelo de autorização/ }),
    ).toHaveAttribute('href', expect.stringContaining(`/api/events/${EVENT_ID}/template`));
  });

  it('records "Vou" and shows it', async () => {
    mockSession(derivedUser([maria]));
    let rsvp: 'pending' | 'yes' = 'pending';
    const bodies: unknown[] = [];
    mockDetail(() =>
      familyView({
        athletes: [
          ownAthlete({ participation: { id: PARTICIPATION_ID, origin: 'convoked', rsvp } }),
        ],
      }),
    );
    server.use(
      http.put('*/api/participations/:id/rsvp', async ({ request }) => {
        bodies.push(await request.json());
        rsvp = 'yes';
        return HttpResponse.json({
          id: PARTICIPATION_ID,
          eventId: EVENT_ID,
          athleteId: MARIA_ID,
          origin: 'convoked',
          rsvp,
          rsvpAt: '2026-12-02T15:00:00.000Z',
        });
      }),
    );
    renderRoutes(PATH);

    const section = await athleteSection();
    await userEvent.click(within(section).getByRole('button', { name: 'Vou' }));

    await waitFor(() =>
      expect(within(section).getByRole('button', { name: 'Vou' })).toHaveAttribute(
        'aria-pressed',
        'true',
      ),
    );
    expect(bodies).toEqual([{ rsvp: 'yes' }]);
    expect(section).toHaveTextContent('Resposta: Vou');
  });

  it('shows why the answer was refused', async () => {
    mockSession(derivedUser([maria]));
    mockDetail(() => familyView());
    server.use(
      http.put('*/api/participations/:id/rsvp', () =>
        HttpResponse.json(errorBody('event_started', 'O evento já começou.'), { status: 409 }),
      ),
    );
    renderRoutes(PATH);
    await userEvent.click(within(await athleteSection()).getByRole('button', { name: 'Não vou' }));
    expect(await inToasts().findByRole('alert')).toHaveTextContent('O evento já começou.');
  });

  it('disables the answer after the start', async () => {
    mockSession(derivedUser([maria]));
    mockDetail(() =>
      familyView({
        startsAt: '2026-12-02T11:00:00.000Z',
        athletes: [ownAthlete({ canAnswer: false })],
      }),
    );
    renderRoutes(PATH);
    const section = await athleteSection();
    expect(within(section).getByRole('button', { name: 'Vou' })).toBeDisabled();
    expect(within(section).getByRole('button', { name: 'Não vou' })).toBeDisabled();
    expect(section).toHaveTextContent('O evento já começou. A resposta não pode mais mudar.');
  });

  it('joins an open event with "Participar"', async () => {
    mockSession(derivedUser([maria]));
    mockDetail(() =>
      familyView({
        access: 'open',
        athletes: [ownAthlete({ participation: null, canAnswer: false, canJoin: true })],
      }),
    );
    const bodies: unknown[] = [];
    server.use(
      http.post('*/api/events/:id/join', async ({ request }) => {
        bodies.push(await request.json());
        return HttpResponse.json(
          {
            id: PARTICIPATION_ID,
            eventId: EVENT_ID,
            athleteId: MARIA_ID,
            origin: 'joined',
            rsvp: 'yes',
            rsvpAt: null,
          },
          { status: 201 },
        );
      }),
    );
    renderRoutes(PATH);
    await userEvent.click(
      within(await athleteSection()).getByRole('button', { name: 'Participar' }),
    );
    await waitFor(() => expect(bodies).toEqual([{ athleteId: MARIA_ID }]));
  });

  it('says "não encontrado" for an event the family may not see', async () => {
    mockSession(derivedUser([maria]));
    server.use(
      http.get('*/api/events/:id', () =>
        HttpResponse.json(errorBody('event_not_found', 'x'), { status: 404 }),
      ),
    );
    renderRoutes(PATH);
    expect(await screen.findByText('Evento não encontrado.')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Voltar à agenda' })).toHaveAttribute(
      'href',
      `/minha-area/${MARIA_ID}?aba=agenda`,
    );
  });

  it('marks the event seen, so "Nova" is gone back on the agenda', async () => {
    mockSession(derivedUser([maria]));
    let seen = false;
    server.use(
      http.post('*/api/events/:id/seen', () => {
        seen = true;
        return new HttpResponse(null, { status: 204 });
      }),
    );
    mockAgenda(() => [agendaEvent({ isNew: !seen })]);
    mockNotices(() => [
      athleteNotices({
        unseen: seen ? [] : [{ participationId: PARTICIPATION_ID, event: agendaEvent() }],
      }),
    ]);
    mockDetail(() => familyView());
    renderRoutes(`/minha-area/${MARIA_ID}?aba=agenda`);

    const day = await screen.findByRole('region', { name: 'sexta-feira, 04/12' });
    expect(within(day).getByRole('link')).toHaveTextContent('Nova');
    await userEvent.click(within(day).getByRole('link'));
    await heading();
    await waitFor(() => expect(seen).toBe(true));
    await userEvent.click(screen.getByRole('link', { name: 'Voltar à agenda' }));

    await waitFor(() =>
      expect(
        within(screen.getByRole('region', { name: 'sexta-feira, 04/12' })).getByRole('link'),
      ).not.toHaveTextContent('Nova'),
    );
    expect(screen.getByRole('tab', { name: /^Agenda/ })).toHaveAccessibleName('Agenda');
  });

  it('brings a signed-out person to the event after signing in', async () => {
    const session = mockSessionStartedByLogin(derivedUser([maria]));
    server.use(
      http.post('*/api/auth/login', () => {
        session.start();
        return HttpResponse.json(derivedUser([maria]));
      }),
    );
    mockDetail(() => familyView());
    const { router } = renderRoutes(PATH);

    await userEvent.type(await screen.findByLabelText('E-mail'), 'joana@example.com');
    await userEvent.type(screen.getByLabelText('Senha'), 'uma-senha-qualquer');
    await userEvent.click(screen.getByRole('button', { name: 'Entrar' }));

    expect(await heading()).toBeVisible();
    expect(router.state.location.pathname).toBe(PATH);
    expect(await athleteSection()).toBeVisible();
  });

  it('lets a coach who is also a guardian answer on the coach view', async () => {
    const coach: CurrentUserWithContexts = {
      ...derivedUser([pedro]),
      roles: ['coach'],
      coachId: 'coach-1',
    };
    mockSession(coach);
    mockDetail(() => coachView({ athletes: [ownAthlete({ athleteId: PEDRO_ID, name: 'Pedro' })] }));
    renderRoutes(PATH);
    const section = await athleteSection('Pedro');
    expect(within(section).getByRole('button', { name: 'Vou' })).toBeEnabled();
    expect(screen.getByRole('tab', { name: 'Participantes' })).toBeVisible();
    expect(screen.getByRole('link', { name: 'Voltar aos eventos' })).toBeVisible();
  });
});
