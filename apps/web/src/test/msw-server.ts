import { currentIsoWeek, isoWeekRange } from '@escolinha/shared';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';

function emptyWeek(request: Request) {
  const week = new URL(request.url).searchParams.get('week') ?? currentIsoWeek(new Date());
  return { week, ...isoWeekRange(week), assignments: [] };
}

/**
 * Reads that run on screens that are not about them: the weeks behind the news badges ("Minha
 * semana" in the menu, "Treinos" in "Minha área") and the answers of a scheduled training. Every
 * test gets them empty unless it mocks one: `server.use` handlers win over these and
 * `resetHandlers` brings them back.
 */
export const server = setupServer(
  http.get('*/api/assignments/week', ({ request }) => HttpResponse.json(emptyWeek(request))),
  http.get('*/api/athletes/:id/week', ({ request, params }) =>
    HttpResponse.json({ athleteId: params.id, ...emptyWeek(request) }),
  ),
  http.get('*/api/assignments/:id/feedback', () => HttpResponse.json([])),
);
