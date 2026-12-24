import { currentIsoWeek, isoWeekRange } from '@escolinha/shared';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';

function emptyWeek(request: Request) {
  const week = new URL(request.url).searchParams.get('week') ?? currentIsoWeek(new Date());
  return { week, ...isoWeekRange(week), assignments: [] };
}

/**
 * Reads that run on screens that are not about them: the weeks behind the news badges ("Minha
 * semana" in the menu, "Agenda" in "Minha área"), the event notices and agenda events, the answers
 * and the roll call of a scheduled training. Every test gets them empty unless it mocks one: `server.use` handlers win over these
 * and `resetHandlers` brings them back.
 */
export const server = setupServer(
  http.get('*/api/assignments/week', ({ request }) => HttpResponse.json(emptyWeek(request))),
  http.get('*/api/athletes/:id/week', ({ request, params }) =>
    HttpResponse.json({ athleteId: params.id, ...emptyWeek(request) }),
  ),
  http.get('*/api/athletes/:id/news', ({ params }) =>
    HttpResponse.json({
      athleteId: params.id,
      from: '2026-11-18',
      to: '2026-12-09',
      unopened: 0,
      unreadComments: 0,
      total: 0,
      firstNewsDate: null,
      firstNewsWeek: null,
    }),
  ),
  http.get('*/api/assignments/news', () =>
    HttpResponse.json({
      from: '2026-11-18',
      to: '2026-12-09',
      unreadComments: 0,
      total: 0,
      firstNewsDate: null,
      firstNewsWeek: null,
    }),
  ),
  http.get('*/api/me/event-notices', () =>
    HttpResponse.json({ athletes: [], authorizationsToReview: null }),
  ),
  http.get('*/api/athletes/:id/events', ({ request, params }) => {
    const query = new URL(request.url).searchParams;
    return HttpResponse.json({
      athleteId: params.id,
      from: query.get('from'),
      to: query.get('to'),
      events: [],
    });
  }),
  // The CBAt section of an athlete's "Dados" tab and the calendar link of "Minha conta": nothing
  // registered, no link yet.
  http.get('*/api/athletes/:id/cbat', () =>
    HttpResponse.json({
      view: 'full',
      cbatNumber: null,
      cbatInscriptionValidUntil: null,
      susCardNumber: null,
    }),
  ),
  http.get('*/api/me/calendar-feed', () => HttpResponse.json({ active: false, createdAt: null })),
  http.post('*/api/events/:id/seen', () => new HttpResponse(null, { status: 204 })),
  http.get('*/api/assignments/:id/feedback', () => HttpResponse.json([])),
  // The decider's queue behind the badge on "Frequência": nothing to decide.
  http.get('*/api/attendance/justifications', () => HttpResponse.json({ justifications: [] })),
  // The review queue behind the badge on "Eventos": nothing to review.
  http.get('*/api/travel-authorizations', () => HttpResponse.json({ authorizations: [] })),
  // The unread counter behind the badge on "Mural": nothing unread.
  http.get('*/api/posts/unread-count', () => HttpResponse.json({ count: 0 })),
  http.post('*/api/posts/seen', () => new HttpResponse(null, { status: 204 })),
  // The count on the chat button of every signed-in screen, and its list: nothing yet.
  http.get('*/api/chat/unread-count', () => HttpResponse.json({ count: 0 })),
  http.get('*/api/chat/conversations', () => HttpResponse.json({ items: [], nextCursor: null })),
  // The "Avisos em destaque" card on Início: no highlights.
  http.get('*/api/posts/highlights', () => HttpResponse.json({ items: [] })),
  // The "Estoque baixo" card on Início: nothing low.
  http.get('*/api/inventory/summary', () =>
    HttpResponse.json({ lowStockCount: 0, openLoansCount: 0 }),
  ),
  // The "Uniformes emprestados" section of an athlete's "Dados" tab (staff view): no loans yet.
  http.get('*/api/athletes/:id/loans', () => HttpResponse.json({ items: [] })),
  // The "Chamada" section of a scheduled training: not opened yet.
  http.get('*/api/assignments/:id/attendance', () =>
    HttpResponse.json(
      { error: { code: 'attendance_not_open', message: 'A chamada ainda não foi aberta.' } },
      { status: 404 },
    ),
  ),
);
