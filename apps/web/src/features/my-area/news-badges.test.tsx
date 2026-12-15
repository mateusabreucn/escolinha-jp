import { screen, waitFor } from '@testing-library/react';
import { HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';
import { useFixedWeek } from '@/features/trainings/assignment-fixtures';
import {
  athleteWeek,
  athleteWeekItem,
  mockAthleteWeek,
} from '@/features/trainings/feedback-fixtures';
import { coachUser, errorBody, mockSession } from '@/test/api-mocks';
import {
  assignmentNews,
  athleteNews,
  mockAssignmentsNews,
  mockAthleteNews,
} from '@/test/news-mocks';
import { renderRoutes } from '@/test/render-routes';
import { MARIA_ID, derivedUser, maria, mockAthletes } from './test-fixtures';

useFixedWeek();

beforeEach(() => {
  localStorage.clear();
  mockAthletes([maria]);
});

const agendaTab = () => screen.findByRole('tab', { name: /^Agenda/ });
const weeksAsked = (calls: { url: URL }[]) =>
  calls.map((call) => call.url.searchParams.get('week'));

describe('the news badges read the 14 days back and 7 ahead (DEV-323)', () => {
  it('shows the total of the news route on "Agenda", not what this week holds', async () => {
    mockSession(derivedUser([maria]));
    mockAthleteWeek((id, week) => athleteWeek(id, [athleteWeekItem({ seen: true })], week));
    mockAthleteNews((id) =>
      athleteNews(id, { total: 5, unopened: 3, unreadComments: 2, firstNewsWeek: '2026-W48' }),
    );
    renderRoutes(`/minha-area/${MARIA_ID}`);

    expect(await screen.findByText('5 novidades')).toBeInTheDocument();
  });

  it('opens "Agenda" on the week of the first news', async () => {
    mockSession(derivedUser([maria]));
    const calls = mockAthleteWeek();
    mockAthleteNews((id) => athleteNews(id, { total: 1, unopened: 1, firstNewsWeek: '2026-W48' }));
    renderRoutes(`/minha-area/${MARIA_ID}?aba=agenda`);

    expect(await agendaTab()).toHaveAttribute('aria-selected', 'true');
    expect(await screen.findByText('23/11/2026 a 29/11/2026')).toBeInTheDocument();
    await waitFor(() => expect(weeksAsked(calls)).toContain('2026-W48'));
    expect(weeksAsked(calls)).not.toContain('2026-W49');
  });

  it('opens "Agenda" on the current week when there is no news', async () => {
    mockSession(derivedUser([maria]));
    const calls = mockAthleteWeek();
    mockAthleteNews((id) => athleteNews(id));
    renderRoutes(`/minha-area/${MARIA_ID}?aba=agenda`);

    expect(await screen.findByText('30/11/2026 a 06/12/2026')).toBeInTheDocument();
    await waitFor(() => expect(weeksAsked(calls)).toEqual(['2026-W49']));
  });

  it('keeps a week named in the address over the first news', async () => {
    mockSession(derivedUser([maria]));
    mockAthleteNews((id) => athleteNews(id, { total: 1, firstNewsWeek: '2026-W48' }));
    renderRoutes(`/minha-area/${MARIA_ID}?aba=agenda&week=2026-W50`);

    expect(await screen.findByText('07/12/2026 a 13/12/2026')).toBeInTheDocument();
  });

  it('shows no count and the current week when the news cannot be read', async () => {
    mockSession(derivedUser([maria]));
    const calls = mockAthleteWeek();
    mockAthleteNews(() => HttpResponse.json(errorBody('internal', 'Falha'), { status: 500 }));
    renderRoutes(`/minha-area/${MARIA_ID}?aba=agenda`);

    expect(await screen.findByText('30/11/2026 a 06/12/2026')).toBeInTheDocument();
    await waitFor(() => expect(weeksAsked(calls)).toEqual(['2026-W49']));
    expect(screen.queryByText(/novidade/)).not.toBeInTheDocument();
  });

  it('shows the total of the staff news route on "Minha semana" and opens its week', async () => {
    mockSession(coachUser);
    mockAssignmentsNews(() =>
      assignmentNews({ total: 4, unreadComments: 4, firstNewsWeek: '2026-W48' }),
    );
    renderRoutes('/minha-conta');

    await waitFor(() =>
      expect(
        screen.getAllByRole('link', { name: 'Minha semana 4 comentários novos' }),
      ).toHaveLength(2),
    );
    for (const link of screen.getAllByRole('link', { name: /^Minha semana/ })) {
      expect(link).toHaveAttribute('href', '/semana?week=2026-W48');
    }
  });

  it('opens the current week from "Minha semana" when there is no news', async () => {
    mockSession(coachUser);
    mockAssignmentsNews(() => assignmentNews());
    renderRoutes('/minha-conta');

    const links = await screen.findAllByRole('link', { name: 'Minha semana' });
    for (const link of links) expect(link).toHaveAttribute('href', '/semana');
  });

  it('shows no count on "Minha semana" when the news cannot be read', async () => {
    mockSession(coachUser);
    mockAssignmentsNews(() => HttpResponse.json(errorBody('internal', 'Falha'), { status: 500 }));
    renderRoutes('/minha-conta');

    const links = await screen.findAllByRole('link', { name: 'Minha semana' });
    for (const link of links) expect(link).toHaveAttribute('href', '/semana');
  });
});
