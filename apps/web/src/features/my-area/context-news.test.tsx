import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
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
import { athleteNews, mockAthleteNews } from '@/test/news-mocks';
import { renderRoutes } from '@/test/render-routes';
import { MARIA_ID, PEDRO_ID, derivedUser, maria, mockAthletes, pedro } from './test-fixtures';

useFixedWeek();

beforeEach(() => {
  localStorage.clear();
  mockAthletes([maria, pedro]);
  server.use(
    http.get('*/api/health', () => HttpResponse.json({ status: 'ok', db: 'ok', version: 'x' })),
  );
});

const switcher = () => screen.findByRole('combobox', { name: 'Área' });
const options = async () =>
  within(await switcher())
    .getAllByRole('option')
    .map((option) => option.textContent);

/** Maria has 1 unseen training; Pedro 1 unseen plus 2 unread comments. */
function mockNews() {
  return mockAthleteWeek((id, week) =>
    athleteWeek(
      id,
      [athleteWeekItem(id === PEDRO_ID ? { seen: false, unreadComments: 2 } : { seen: false })],
      week,
    ),
  );
}

describe('news per child in the "Área" switcher (DEV-182)', () => {
  it("shows each area's own count of this week", async () => {
    mockSession(derivedUser([maria, pedro]));
    mockNews();
    const asked = mockAthleteNews((id) =>
      athleteNews(id, id === PEDRO_ID ? { total: 3 } : { total: 1 }),
    );
    renderRoutes('/minha-conta');

    await waitFor(async () =>
      expect(await options()).toEqual([
        'Escolher…',
        'Minha área (1 novidade)',
        'Área de Pedro (3 novidades)',
      ]),
    );
    expect(new Set(asked)).toEqual(new Set([MARIA_ID, PEDRO_ID]));
  });

  it('flags the news of the child that is not on screen while the list is closed', async () => {
    mockSession(derivedUser([maria, pedro]));
    mockNews();
    renderRoutes(`/minha-area/${MARIA_ID}`);

    expect(await screen.findByText('3 novidades em outras áreas')).toBeInTheDocument();
  });

  it('flags no "other areas" for someone with a single area (DEV-185)', async () => {
    mockSession(derivedUser([maria]));
    mockNews();
    renderRoutes('/minha-conta');

    await waitFor(async () =>
      expect(await options()).toEqual(['Escolher…', 'Minha área (1 novidade)']),
    );
    expect(screen.queryByText(/em outras áreas/)).not.toBeInTheDocument();
  });

  it('counts every area when none is on screen (DEV-185)', async () => {
    mockSession(derivedUser([maria, pedro]));
    mockNews();
    renderRoutes('/minha-conta');

    expect(await screen.findByText('4 novidades em outras áreas')).toBeInTheDocument();
  });

  it('shows no count and no badge for an area without news', async () => {
    mockSession(derivedUser([maria, pedro]));
    mockAthleteWeek((id, week) =>
      athleteWeek(id, id === MARIA_ID ? [athleteWeekItem({ seen: false })] : [], week),
    );
    renderRoutes(`/minha-area/${MARIA_ID}`);

    await waitFor(async () =>
      expect(await options()).toEqual(['Minha área (1 novidade)', 'Área de Pedro']),
    );
    expect(screen.queryByText(/em outras áreas/)).not.toBeInTheDocument();
  });

  it('keeps switching when a week cannot be read', async () => {
    mockSession(derivedUser([maria, pedro]));
    server.use(
      http.get('*/api/athletes/:id/week', () =>
        HttpResponse.json(errorBody('internal_error', 'boom'), { status: 500 }),
      ),
    );
    const { router } = renderRoutes(`/minha-area/${MARIA_ID}`);

    await userEvent.selectOptions(await switcher(), PEDRO_ID);

    expect(router.state.location.pathname).toBe(`/minha-area/${PEDRO_ID}`);
    expect(await options()).toEqual(['Minha área', 'Área de Pedro']);
  });
});
