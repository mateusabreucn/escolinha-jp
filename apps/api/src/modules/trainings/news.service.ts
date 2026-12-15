import { can, currentIsoWeek, newsWindow, type Actor } from '@escolinha/shared';
import type { z } from 'zod';
import { forbidden, notFound } from '../../http/errors.js';
import {
  assignmentsInRange,
  assignmentsReaching,
  findAssignments,
  findAthlete,
  seenAssignmentIds,
} from './assignments.repository.js';
import { loadAll, type AssignmentsDeps } from './assignments.service.js';
import { unreadByAssignment } from './feedback.repository.js';
import type { assignmentNewsSchema, athleteNewsSchema } from './news.schemas.js';
import { todayOf } from './trainings.service.js';

// News badges (M5-D22, widened by M10 D2 and DEV-178): the count covers the last 14 days and the
// next 7, not the current week, under the same rules as the week views.

/** Where the news starts: the earliest date, with the ISO week that holds it. */
function firstNews(dates: readonly string[]) {
  const first = [...dates].sort()[0];
  return {
    firstNewsDate: first ?? null,
    // Noon UTC is the same calendar day in Rio Verde, so the week is the one of that day.
    firstNewsWeek: first === undefined ? null : currentIsoWeek(new Date(`${first}T12:00:00Z`)),
  };
}

/**
 * `GET /athletes/:id/news`: what is new for the caller about one athlete's trainings in the
 * window. Same access as `GET /athletes/:id/week` (`athleteWeek.read`, else 404) and the same
 * counts: an assignment that reaches the athlete and the caller has not opened, plus the unread
 * comments under the athlete's answer, which count only where `feedback.read` allows reading it.
 */
export async function athleteNews(
  deps: AssignmentsDeps,
  actor: Actor,
  athleteId: string,
): Promise<z.input<typeof athleteNewsSchema>> {
  const athlete = await findAthlete(deps.db, athleteId);
  if (!athlete || !can(actor, 'athleteWeek.read', { athleteId: athlete.id })) {
    throw notFound('athlete_not_found', 'Atleta não encontrado.');
  }
  const window = newsWindow(deps.now());
  const reaching = await assignmentsReaching(
    deps.db,
    athlete.id,
    window.from,
    window.to,
    todayOf(deps),
  );
  const ids = reaching.map((row) => row.assignmentId);
  const [loaded, seen, unread] = await Promise.all([
    findAssignments(deps.db, ids).then((records) => loadAll(deps.db, records)),
    seenAssignmentIds(deps.db, actor.userId, athlete.id, ids),
    unreadByAssignment(deps.db, actor.userId, ids, athlete.id),
  ]);
  let unopened = 0;
  let unreadComments = 0;
  const datesWithNews: string[] = [];
  for (const item of loaded) {
    const { row } = item.record;
    const readable = can(actor, 'feedback.read', { athleteId: athlete.id, assignment: item.ref });
    const comments = readable ? (unread.get(row.id) ?? 0) : 0;
    const isNew = seen.has(row.id) ? 0 : 1;
    unopened += isNew;
    unreadComments += comments;
    if (isNew + comments > 0) datesWithNews.push(row.date);
  }
  return {
    athleteId: athlete.id,
    ...window,
    unopened,
    unreadComments,
    total: unopened + unreadComments,
    ...firstNews(datesWithNews),
  };
}

/**
 * `GET /assignments/news`: the unread comments, in the window, under the assignments the caller
 * manages (`assignments.readWeek`, then `assignments.read` on each, as in "Minha semana").
 */
export async function assignmentNews(
  deps: AssignmentsDeps,
  actor: Actor,
): Promise<z.input<typeof assignmentNewsSchema>> {
  if (!can(actor, 'assignments.readWeek')) throw forbidden();
  const window = newsWindow(deps.now());
  const records = await assignmentsInRange(deps.db, window);
  const unread = await unreadByAssignment(
    deps.db,
    actor.userId,
    records.map((record) => record.row.id),
  );
  // Only the assignments with unread comments are loaded; the policy still decides which count.
  const withNews = await loadAll(
    deps.db,
    records.filter((record) => (unread.get(record.row.id) ?? 0) > 0),
  );
  let unreadComments = 0;
  const datesWithNews: string[] = [];
  for (const item of withNews) {
    if (!can(actor, 'assignments.read', item.ref)) continue;
    unreadComments += unread.get(item.record.row.id) ?? 0;
    datesWithNews.push(item.record.row.date);
  }
  return {
    ...window,
    unreadComments,
    total: unreadComments,
    ...firstNews(datesWithNews),
  };
}
