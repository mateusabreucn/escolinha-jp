import { screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  EVENT_ID,
  PARTICIPATION_ID,
  athleteNotices,
  mockNotices,
  noticeEvent,
} from '@/features/my-area/agenda-fixtures';
import {
  MARIA_ID,
  derivedUser,
  maria,
  mockAthletes,
  pedro,
  staffUser,
} from '@/features/my-area/test-fixtures';
import { useFixedWeek } from '@/features/trainings/assignment-fixtures';
import { mockSession } from '@/test/api-mocks';
import { server } from '@/test/msw-server';
import { renderRoutes } from '@/test/render-routes';
import { http, HttpResponse } from 'msw';

useFixedWeek();

beforeEach(() => {
  localStorage.clear();
  mockAthletes([maria, pedro]);
  server.use(
    http.get('*/api/health', () => HttpResponse.json({ status: 'ok', db: 'ok', version: 'x' })),
  );
});

const todayEvent = noticeEvent({
  title: 'Festa',
  startsAt: '2026-12-02T21:00:00.000Z',
  endsAt: '2026-12-02T23:00:00.000Z',
});
const withToday = () => [
  athleteNotices({
    today: [{ participationId: PARTICIPATION_ID, rsvp: 'yes', event: todayEvent }],
  }),
];

const card = () => screen.findByRole('region', { name: 'Hoje' });

describe('Início, card "Hoje"', () => {
  it('shows a family the events of today, with the way to their area', async () => {
    mockSession(derivedUser([maria]));
    mockNotices(withToday);
    const { router } = renderRoutes('/');

    const today = await card();
    const link = within(today).getByRole('link', { name: /Festa/ });
    expect(link).toHaveAttribute('href', `/eventos/${EVENT_ID}`);
    expect(link).toHaveTextContent('18:00 às 20:00');
    expect(link).toHaveTextContent('Maria Souza');
    expect(screen.getByRole('link', { name: 'Ir para Minha área' })).toHaveAttribute(
      'href',
      `/minha-area/${MARIA_ID}`,
    );
    expect(router.state.location.pathname).toBe('/');
  });

  it('still sends a family with nothing today to their area', async () => {
    mockSession(derivedUser([maria]));
    mockNotices(() => [athleteNotices()]);
    const { router } = renderRoutes('/');
    await screen.findByRole('heading', { name: 'Maria Souza' });
    expect(router.state.location.pathname).toBe(`/minha-area/${MARIA_ID}`);
  });

  it('shows the card to staff who also have an athlete', async () => {
    mockSession(staffUser([maria]));
    mockNotices(withToday);
    renderRoutes('/');
    expect(await card()).toHaveTextContent('Festa');
    expect(screen.getByRole('heading', { name: 'Início' })).toBeVisible();
  });
});
