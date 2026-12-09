import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it, vi } from 'vitest';
import { coachUser, errorBody, mockSession } from '@/test/api-mocks';
import { server } from '@/test/msw-server';
import { renderRoutes } from '@/test/render-routes';
import { EVENT_ID, coachView, mockEvent, useFixedToday } from './test-fixtures';

useFixedToday();

const PATH = `/eventos/${EVENT_ID}?aba=chamada`;

/** 07/12 to 09/12 in Rio Verde; "today" is 08/12. */
const event = coachView({
  startsAt: '2026-12-07T11:00:00.000Z',
  endsAt: '2026-12-09T21:00:00.000Z',
  countsForAttendance: true,
});

const DAYS = [
  { date: '2026-12-07', session: { id: 's1', marked: 12, expected: 15 } },
  { date: '2026-12-08', session: null },
  { date: '2026-12-09', session: null },
];

function mockTab(view = event, days = DAYS) {
  mockSession(coachUser);
  mockEvent(view);
  server.use(http.get('*/api/events/:id/attendance', () => HttpResponse.json({ days })));
}

const day = (name: RegExp) => screen.findByRole('listitem', { name });

describe('the Chamada tab of an event', () => {
  it('lists each day with its roll call', async () => {
    mockTab();

    renderRoutes(PATH);

    const first = await day(/07\/12\/2026/);
    expect(within(first).getByText('Dia 1 de 3')).toBeVisible();
    expect(within(first).getByRole('link', { name: /Chamada: 12 de 15 marcados/ })).toHaveAttribute(
      'href',
      `/chamada/evento/${EVENT_ID}/2026-12-07`,
    );
    const today = await day(/08\/12\/2026/);
    expect(within(today).getByRole('link', { name: /Fazer chamada/ })).toHaveAttribute(
      'href',
      `/chamada/evento/${EVENT_ID}/2026-12-08`,
    );
    const tomorrow = await day(/09\/12\/2026/);
    expect(within(tomorrow).queryByRole('link')).not.toBeInTheDocument();
    expect(within(tomorrow).getByText('A chamada abre no dia do evento.')).toBeVisible();
  });

  it('is offered only when the event counts for attendance', async () => {
    mockTab({ ...event, countsForAttendance: false });

    renderRoutes(PATH);

    expect(await screen.findByRole('tab', { name: 'Detalhes' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(screen.queryByRole('tab', { name: 'Chamada' })).not.toBeInTheDocument();
  });

  it('offers no new roll call on a cancelled event, and keeps the taken ones', async () => {
    mockTab({ ...event, cancelledAt: '2026-12-08T12:00:00.000Z', cancelReason: 'Chuva' });

    renderRoutes(PATH);

    expect(
      within(await day(/07\/12\/2026/)).getByRole('link', { name: /Chamada: 12 de 15/ }),
    ).toBeVisible();
    const today = await day(/08\/12\/2026/);
    expect(within(today).queryByRole('link')).not.toBeInTheDocument();
    expect(within(today).getByText('Chamada não feita')).toBeVisible();
  });

  it('says it could not load, and tries again', async () => {
    mockSession(coachUser);
    mockEvent(event);
    const answer = vi
      .fn()
      .mockReturnValueOnce(HttpResponse.json(errorBody('internal', 'x'), { status: 500 }))
      .mockReturnValue(HttpResponse.json({ days: DAYS }));
    server.use(http.get('*/api/events/:id/attendance', () => answer() as Response));
    renderRoutes(PATH);

    expect(await screen.findByText('Não foi possível carregar a chamada.')).toBeVisible();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Tentar novamente' }));

    expect(await day(/07\/12\/2026/)).toBeVisible();
  });
});
