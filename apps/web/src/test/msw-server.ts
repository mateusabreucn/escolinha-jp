import { currentIsoWeek, isoWeekRange } from '@escolinha/shared';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';

function emptyWeek(request: Request) {
  const week = new URL(request.url).searchParams.get('week') ?? currentIsoWeek(new Date());
  return { week, ...isoWeekRange(week), assignments: [] };
}

/**
 * Reads that run on screens that are not about them: the weeks behind the news badges ("Minha
 * semana" in the menu, "Treinos" in "Minha área"), the answers and the roll call of a scheduled
 * training. Every test gets them empty unless it mocks one: `server.use` handlers win over these
 * and `resetHandlers` brings them back.
 */
export const server = setupServer(
  http.get('*/api/assignments/week', ({ request }) => HttpResponse.json(emptyWeek(request))),
  http.get('*/api/athletes/:id/week', ({ request, params }) =>
    HttpResponse.json({ athleteId: params.id, ...emptyWeek(request) }),
  ),
  http.get('*/api/assignments/:id/feedback', () => HttpResponse.json([])),
  // The decider's queue behind the badge on "Frequência": nothing to decide.
  http.get('*/api/attendance/justifications', () => HttpResponse.json({ justifications: [] })),
  // The review queue behind the badge on "Eventos": nothing to review.
  http.get('*/api/travel-authorizations', () => HttpResponse.json({ authorizations: [] })),
  // The "Chamada" section of a scheduled training: not opened yet.
  http.get('*/api/assignments/:id/attendance', () =>
    HttpResponse.json(
      { error: { code: 'attendance_not_open', message: 'A chamada ainda não foi aberta.' } },
      { status: 404 },
    ),
  ),
);
