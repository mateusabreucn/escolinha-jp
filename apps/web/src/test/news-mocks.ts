import type { AssignmentNews, AthleteNews } from '@escolinha/api-client';
import { http, HttpResponse } from 'msw';
import { server } from '@/test/msw-server';

/** Fixed window of the news routes in tests: 14 days before and 7 after 2026-12-02. */
const WINDOW = { from: '2026-11-18', to: '2026-12-09' };

const NO_NEWS = { unreadComments: 0, total: 0, firstNewsDate: null, firstNewsWeek: null };

export function athleteNews(athleteId: string, overrides: Partial<AthleteNews> = {}): AthleteNews {
  return { athleteId, ...WINDOW, ...NO_NEWS, unopened: 0, ...overrides };
}

export function assignmentNews(overrides: Partial<AssignmentNews> = {}): AssignmentNews {
  return { ...WINDOW, ...NO_NEWS, ...overrides };
}

/** `GET /api/athletes/:id/news` answers with `respond(athleteId)`; records the ids asked for. */
export function mockAthleteNews(respond: (athleteId: string) => AthleteNews | Response) {
  const asked: string[] = [];
  server.use(
    http.get('*/api/athletes/:id/news', ({ params }) => {
      asked.push(String(params.id));
      const answer = respond(String(params.id));
      return answer instanceof Response ? answer : HttpResponse.json(answer);
    }),
  );
  return asked;
}

/** `GET /api/assignments/news` answers with `respond()`; returns the number of requests so far. */
export function mockAssignmentsNews(respond: () => AssignmentNews | Response) {
  const asked = { count: 0 };
  server.use(
    http.get('*/api/assignments/news', () => {
      asked.count += 1;
      const answer = respond();
      return answer instanceof Response ? answer : HttpResponse.json(answer);
    }),
  );
  return asked;
}
