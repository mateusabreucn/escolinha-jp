import { can, eventDays, localDay, type Actor } from '@escolinha/shared';
import type { z } from 'zod';
import { forbidden, HttpError, notFound } from '../../http/errors.js';
import { recordAudit } from '../audit/audit.service.js';
import type { DbExecutor } from '../auth/auth.repository.js';
import { visibleEvent } from '../events/events.service.js';
import type { RequestMeta } from '../trainings/trainings.service.js';
import {
  eventExpectedAthletes,
  eventSessionSummaries,
  findSessionByEventDay,
  insertRecords,
  insertSession,
} from './attendance.repository.js';
import type {
  eventAttendanceDaysSchema,
  eventAttendanceSessionSchema,
} from './attendance.schemas.js';
import {
  ensureEventTakesRollCalls,
  eventSessionView,
  expectedRecords,
  type AttendanceDeps,
} from './attendance.service.js';
import { ensureMonthOpen } from './month-gate.js';

// Roll calls of an event day (M7-D33). Marks, adds and removals use the session routes of M6
// (`attendance.service.ts`).

type EventSessionView = z.input<typeof eventAttendanceSessionSchema>;
type EventDays = z.input<typeof eventAttendanceDaysSchema>;

/**
 * The event as someone who takes its roll calls: 404 when it does not exist or they may not see
 * it, 403 when they see it and are not management, admin or a coach (M7 spec §4.1).
 */
async function rollCallEvent(db: DbExecutor, actor: Actor, eventId: string) {
  const { row } = await visibleEvent(db, actor, eventId);
  if (!can(actor, 'attendance.open', { kind: 'event', eventId })) throw forbidden();
  return row;
}

/**
 * `POST /events/:id/attendance/:date` (M7-D33). Under the event's lock (`no key update`: two opens
 * run one after the other, and no edit, cancel or participation write runs beside it): the date
 * must be a day of the event (400 `date_outside_event`) and the event take roll calls (409
 * `event_cancelled`, `event_attendance_disabled`); an existing session is returned as it is (200);
 * otherwise the day must have come (409 `attendance_not_open_yet`) and its month be open (409
 * `attendance_month_closed`), and the expected list is frozen now.
 */
export async function openEventRollCall(
  deps: AttendanceDeps,
  actor: Actor,
  eventId: string,
  date: string,
  meta: RequestMeta,
): Promise<{ session: EventSessionView; created: boolean }> {
  const now = deps.now();
  const opened = await deps.db.transaction(async (tx) => {
    // Without the lock first, so a caller who may not open never holds it.
    await rollCallEvent(tx, actor, eventId);
    const { row } = await visibleEvent(tx, actor, eventId, tx, 'no key update');
    if (!eventDays(row).includes(date)) {
      throw new HttpError(400, 'date_outside_event', 'Esta data não é um dia do evento.');
    }
    ensureEventTakesRollCalls(row);
    const existing = await findSessionByEventDay(tx, eventId, date);
    if (existing) return { id: existing.id, created: false };

    if (date > localDay(now)) {
      throw new HttpError(
        409,
        'attendance_not_open_yet',
        'A chamada só pode ser aberta a partir do dia do evento.',
      );
    }
    const reopeningId = await ensureMonthOpen(tx, date, now);
    const session = await insertSession(tx, {
      eventId,
      date,
      openedBy: actor.userId,
      openedAt: now,
    });
    if (!session) throw new Error('roll call insert found a session under the event lock');

    const expected = await eventExpectedAthletes(tx, eventId, row.access);
    await insertRecords(tx, expectedRecords(session.id, expected));
    await recordAudit(tx, {
      actor,
      action: 'attendance.open',
      entity: 'attendance_session',
      entityId: session.id,
      after: {
        eventId,
        date,
        expected: expected.length,
        ...(reopeningId ? { reopeningId } : {}),
      },
      ip: meta.ip,
    });
    return { id: session.id, created: true };
  });
  return { session: await eventSessionView(deps.db, opened.id), created: opened.created };
}

/** `GET /events/:id/attendance/:date`: reads even on a cancelled or unchecked event (M7-D35). */
export async function readEventRollCall(
  deps: AttendanceDeps,
  actor: Actor,
  eventId: string,
  date: string,
): Promise<EventSessionView> {
  await rollCallEvent(deps.db, actor, eventId);
  const session = await findSessionByEventDay(deps.db, eventId, date);
  if (!session) {
    throw notFound('attendance_not_open', 'A chamada deste dia ainda não foi aberta.');
  }
  return eventSessionView(deps.db, session.id);
}

/** `GET /events/:id/attendance`: every day of the event with its session summary, or none. */
export async function listEventRollCalls(
  deps: AttendanceDeps,
  actor: Actor,
  eventId: string,
): Promise<EventDays> {
  const row = await rollCallEvent(deps.db, actor, eventId);
  const sessions = new Map((await eventSessionSummaries(deps.db, eventId)).map((s) => [s.date, s]));
  return {
    days: eventDays(row).map((date) => {
      const found = sessions.get(date);
      return {
        date,
        session: found ? { id: found.id, marked: found.marked, expected: found.expected } : null,
      };
    }),
  };
}
