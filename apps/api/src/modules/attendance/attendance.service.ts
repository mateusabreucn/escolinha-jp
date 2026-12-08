import {
  can,
  effectiveStatus,
  isMonthOpen,
  localDay,
  monthCloseAt,
  monthOf,
  ON_LEAVE_ATTENDANCE_NOTE,
  type Actor,
  type AttendanceMarksBody,
  type AttendanceSessionRef,
  type AttendanceStatus,
} from '@escolinha/shared';
import type { z } from 'zod';
import type { Db } from '../../db/client.js';
import { HttpError, notFound } from '../../http/errors.js';
import { recordAudit } from '../audit/audit.service.js';
import type { DbExecutor, DbTransaction } from '../auth/auth.repository.js';
import {
  assignmentNotFound,
  expectedAthletes,
  loadAssignment,
  lockAssignmentForRollCall,
} from '../trainings/assignments.service.js';
import type { RequestMeta } from '../trainings/trainings.service.js';
import {
  findSessionByAssignment,
  insertRecords,
  insertSession,
  listedRecords,
  lockRecords,
  lockSession,
  removeRecord,
  restoreRecord,
  sessionOpener,
  shareLockLiveAthlete,
  shareLockOpenReopening,
  updateMark,
  type RecordState,
  type RecordView,
  type SessionRow,
} from './attendance.repository.js';
import type {
  attendanceMarksResultSchema,
  attendanceRecordSchema,
  attendanceSessionSchema,
} from './attendance.schemas.js';

export interface AttendanceDeps {
  db: Db;
  /** The server clock: today in Rio Verde, the month gate and the upper clamp of `markedAt`. */
  now: () => Date;
}

type SessionView = z.input<typeof attendanceSessionSchema>;
type RecordResponse = z.input<typeof attendanceRecordSchema>;
type MarksResult = z.input<typeof attendanceMarksResultSchema>;

/** Audit entity of every roll call action (labels in `packages/shared/src/audit/labels.ts`). */
const ENTITY = 'attendance_session';

/**
 * How far ahead of the server a `markedAt` may be and still be compared as a time (clamped to
 * now). A mark further ahead comes from a phone whose clock is wrong: its real tap time is
 * unknown, so it only fills a record nobody marked yet (see `wins`).
 */
export const MARKED_AT_FUTURE_TOLERANCE_MS = 2 * 60_000;

const sessionNotFound = () => notFound('attendance_session_not_found', 'Chamada não encontrada.');
const attendanceNotOpen = () =>
  notFound('attendance_not_open', 'A chamada deste treino ainda não foi aberta.');
const notOpenYet = () =>
  new HttpError(
    409,
    'attendance_not_open_yet',
    'A chamada só pode ser aberta a partir do dia do treino.',
  );
const athleteNotFound = () => notFound('athlete_not_found', 'Atleta não encontrado.');
const athleteInactive = () =>
  new HttpError(409, 'athlete_inactive', 'Este atleta está inativo e não pode entrar na chamada.');
const athleteAlreadyInSession = () =>
  new HttpError(409, 'athlete_already_in_session', 'Este atleta já está na chamada.');
const athleteNotInSession = () =>
  notFound('athlete_not_in_session', 'Este atleta não está na chamada.');

const MONTH_NAME = new Intl.DateTimeFormat('pt-BR', {
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});

/** "novembro de 2026" for `2026-11`. */
function monthLabel(month: string): string {
  const [year, number] = month.split('-').map(Number) as [number, number];
  return MONTH_NAME.format(new Date(Date.UTC(year, number - 1, 1)));
}

export const monthClosed = (month: string) =>
  new HttpError(
    409,
    'attendance_month_closed',
    `A frequência de ${monthLabel(month)} está fechada. Só a gestão pode reabrir o mês.`,
  );

// Month gate (M6-D11, D12)

/** Whether a month (`YYYY-MM`) takes writes now, and the reopening that lets them through. */
export type LockedMonthState = { open: true; reopeningId: string | null } | { open: false };

/**
 * The state of `month` at `now` for a write about to happen. While the month is in its normal
 * window nothing is read (`reopeningId: null`). After it, its reopening nobody closed is
 * share-locked until the write commits, so "Fechar mês" (an update of that row, DEV-192) waits
 * for writes in progress; a reopening past its `closes_at` keeps `closed_at` null and counts as
 * closed (`isMonthOpen`).
 */
export async function lockedMonthState(
  tx: DbTransaction,
  month: string,
  now: Date,
): Promise<LockedMonthState> {
  if (now < monthCloseAt(month)) return { open: true, reopeningId: null };
  const reopening = await shareLockOpenReopening(tx, `${month}-01`);
  if (!reopening || !isMonthOpen(month, now, reopening)) return { open: false };
  return { open: true, reopeningId: reopening.id };
}

/**
 * Refuses a write on a roll call of `date` when its month is closed at `now`. Answers the id of
 * the reopening that lets it through (every write in it is audited, M6-D10), or null while the
 * month is still in its normal window.
 */
async function ensureMonthOpen(tx: DbTransaction, date: string, now: Date): Promise<string | null> {
  const month = monthOf(date);
  const state = await lockedMonthState(tx, month, now);
  if (!state.open) throw monthClosed(month);
  return state.reopeningId;
}

// Access

/** A session of a training assignment, the only kind these routes serve for now. */
type TrainingSessionRow = SessionRow & { assignmentId: string };

/** Event day sessions (M7-D33) have no assignment: no route opens or serves them yet. */
const isTrainingSession = (session: SessionRow): session is TrainingSessionRow =>
  session.assignmentId !== null;

/**
 * Locks the session (every write of a session runs alone, `lockSession`), then checks the rule on
 * it with its assignment loaded. Anyone who does not manage the assignment gets the same 404 as a
 * session that does not exist (M6-D3), before any other check.
 */
async function lockedSession(
  tx: DbTransaction,
  actor: Actor,
  sessionId: string,
  action: 'attendance.mark' | 'attendance.manageAthletes',
): Promise<TrainingSessionRow> {
  const session = await lockSession(tx, sessionId);
  if (!session || !isTrainingSession(session)) throw sessionNotFound();
  const loaded = await loadAssignment(tx, session.assignmentId);
  const ref: AttendanceSessionRef | undefined = loaded && {
    sessionId: session.id,
    assignment: loaded.ref,
  };
  if (!ref || !can(actor, action, ref)) throw sessionNotFound();
  return session;
}

// Views

function recordView(record: RecordView, date: string): RecordResponse {
  return {
    athleteId: record.athleteId,
    fullName: record.fullName,
    status: record.status,
    effectiveStatus: effectiveStatus(record, record.acceptedPeriods, date),
    note: record.note,
    markedAt: record.markedAt?.toISOString() ?? null,
    markedBy: record.markedBy,
    added: record.added,
    personalized: record.personalized,
    justification:
      record.acceptedPeriods.length > 0
        ? 'accepted'
        : record.pendingJustification
          ? 'pending'
          : null,
  };
}

async function sessionView(db: DbExecutor, sessionId: string): Promise<SessionView> {
  const found = await sessionOpener(db, sessionId);
  const session = found?.session;
  if (!found || !session || !isTrainingSession(session)) throw sessionNotFound();
  const { openerName } = found;
  const records = await listedRecords(db, session);
  return {
    id: session.id,
    assignmentId: session.assignmentId,
    date: session.date,
    openedAt: session.openedAt.toISOString(),
    openedBy: { userId: session.openedBy, fullName: openerName },
    records: records.map((record) => recordView(record, session.date)),
  };
}

// Opening and reading

/**
 * `POST /assignments/:id/attendance` (M6-D4, D5). Under the assignment's lock: an existing session
 * is returned as it is (200); otherwise the date must have come (409 `attendance_not_open_yet`)
 * and its month be open (409 `attendance_month_closed`), and the expected list is frozen now.
 */
export async function openRollCall(
  deps: AttendanceDeps,
  actor: Actor,
  assignmentId: string,
  meta: RequestMeta,
): Promise<{ session: SessionView; created: boolean }> {
  const now = deps.now();
  const today = localDay(now);
  const opened = await deps.db.transaction(async (tx) => {
    const loaded = await lockAssignmentForRollCall(tx, assignmentId);
    if (!loaded || !can(actor, 'attendance.open', loaded.ref)) throw assignmentNotFound();
    const existing = await findSessionByAssignment(tx, assignmentId);
    if (existing) return { id: existing.id, created: false };

    const { row } = loaded.record;
    if (row.date > today) throw notOpenYet();
    const reopeningId = await ensureMonthOpen(tx, row.date, now);
    const session = await insertSession(tx, {
      assignmentId,
      date: row.date,
      openedBy: actor.userId,
      openedAt: now,
    });
    if (!session) throw new Error('roll call insert found a session under the assignment lock');

    const expected = await expectedAthletes(tx, loaded, today);
    await insertRecords(
      tx,
      expected.map((athlete) => ({
        sessionId: session.id,
        athleteId: athlete.athleteId,
        // Leave is not an absence (M6-D5): the athlete enters excused, never marked by anyone.
        ...(athlete.status === 'on_leave'
          ? { status: 'excused' as const, note: ON_LEAVE_ATTENDANCE_NOTE }
          : {}),
      })),
    );
    await recordAudit(tx, {
      actor,
      action: 'attendance.open',
      entity: ENTITY,
      entityId: session.id,
      after: {
        assignmentId,
        date: row.date,
        expected: expected.length,
        ...(reopeningId ? { reopeningId } : {}),
      },
      ip: meta.ip,
    });
    return { id: session.id, created: true };
  });
  return { session: await sessionView(deps.db, opened.id), created: opened.created };
}

/**
 * `GET /assignments/:id/attendance`. A caller who does not manage the assignment gets 404
 * `assignment_not_found` whether or not the roll call exists; only a manager learns that it was
 * not opened yet (404 `attendance_not_open`).
 */
export async function readRollCall(
  deps: AttendanceDeps,
  actor: Actor,
  assignmentId: string,
): Promise<SessionView> {
  const loaded = await loadAssignment(deps.db, assignmentId);
  if (!loaded) throw assignmentNotFound();
  const session = await findSessionByAssignment(deps.db, assignmentId);
  if (!session) {
    if (!can(actor, 'attendance.open', loaded.ref)) throw assignmentNotFound();
    throw attendanceNotOpen();
  }
  if (!can(actor, 'attendance.read', { sessionId: session.id, assignment: loaded.ref })) {
    throw assignmentNotFound();
  }
  return sessionView(deps.db, session.id);
}

// Marks (M6-D7)

interface Held {
  status: AttendanceStatus | null;
  markedAt: Date | null;
}

const clamp = (time: Date, from: Date, to: Date) =>
  new Date(Math.min(Math.max(time.getTime(), from.getTime()), to.getTime()));

/**
 * Whether a mark at `markedAt` (already clamped) beats what the record holds (M6-D7):
 * - a record nobody marked yet takes any mark (an athlete on leave entered excused unmarked);
 * - against a mark written earlier in the same batch, the later entry wins a tie (the phone sent
 *   them in tap order, and a phone clock behind clamps both to the opening);
 * - a mark from too far in the future (`untrusted`) never beats a stored mark: once clamped to
 *   now, a resend arriving later would look newer than marks made after the real tap;
 * - otherwise the strictly newer time wins; on a tie the stored mark stays (first writer wins),
 *   so a resend changes nothing.
 */
function wins(
  held: Held,
  markedAt: Date,
  writtenInThisBatch: boolean,
  untrusted: boolean,
): boolean {
  if (held.markedAt === null) return true;
  if (writtenInThisBatch) return markedAt.getTime() >= held.markedAt.getTime();
  if (untrusted) return false;
  return markedAt.getTime() > held.markedAt.getTime();
}

/**
 * `PUT /attendance/sessions/:id/records` (M6-D7, D10). Under the session lock: each mark is judged
 * alone against the stored record and the marks before it in the batch; the closed month or a
 * session the caller does not manage refuses the whole batch. `marked_by` is the caller. A
 * `present` or `absent` mark that wins also clears the record's note ("Afastado", M6-D5). One
 * audit row per record whose status changed, from the stored status to the final one, except the
 * first status of a record nobody ever marked (the roll call itself), unless the month is
 * reopened (then every change, with the reopening id). Resending changes nothing and writes no
 * audit row.
 */
export async function markRecords(
  deps: AttendanceDeps,
  actor: Actor,
  sessionId: string,
  body: AttendanceMarksBody,
  meta: RequestMeta,
): Promise<MarksResult> {
  const now = deps.now();
  return deps.db.transaction(async (tx) => {
    const session = await lockedSession(tx, actor, sessionId, 'attendance.mark');
    const reopeningId = await ensureMonthOpen(tx, session.date, now);
    const athleteIds = [...new Set(body.records.map((mark) => mark.athleteId))];
    const stored = new Map<string, RecordState>(
      (await lockRecords(tx, session.id, athleteIds)).map((row) => [row.athleteId, row]),
    );
    const held = new Map<string, Held>();
    const written = new Set<string>();
    /** Athletes who got a winning `present` or `absent`, so their note no longer holds. */
    const attended = new Set<string>();
    const result: MarksResult = { applied: [], stale: [], rejected: [] };

    for (const mark of body.records) {
      const record = stored.get(mark.athleteId);
      if (!record || record.personDeleted) {
        result.rejected.push({ ...mark, code: 'athlete_not_in_session' });
        continue;
      }
      if (record.removedAt !== null) {
        result.rejected.push({ ...mark, code: 'athlete_removed' });
        continue;
      }
      const sent = new Date(mark.markedAt);
      const untrusted = sent.getTime() > now.getTime() + MARKED_AT_FUTURE_TOLERANCE_MS;
      const markedAt = clamp(sent, session.openedAt, now);
      const current = held.get(mark.athleteId) ?? record;
      if (wins(current, markedAt, written.has(mark.athleteId), untrusted)) {
        held.set(mark.athleteId, { status: mark.status, markedAt });
        written.add(mark.athleteId);
        if (mark.status === 'present' || mark.status === 'absent') attended.add(mark.athleteId);
        result.applied.push(mark);
      } else if (current.status === mark.status) {
        // What the caller asked for is what the server holds: a resend, applied as before.
        result.applied.push(mark);
      } else {
        result.stale.push({
          ...mark,
          current: { status: current.status, markedAt: current.markedAt?.toISOString() ?? null },
        });
      }
    }

    for (const athleteId of written) {
      const before = stored.get(athleteId) as RecordState;
      const after = held.get(athleteId) as Held & { markedAt: Date };
      await updateMark(tx, session.id, athleteId, {
        status: after.status,
        markedAt: after.markedAt,
        markedBy: actor.userId,
        ...(attended.has(athleteId) ? { note: null } : {}),
      });
      if (before.status === after.status) continue;
      // The first status of a record nobody marked is the roll call itself (M6-D10). A record that
      // was marked and cleared is not new: setting it again stays traceable.
      const firstMark = before.markedAt === null && before.status === null;
      if (firstMark && reopeningId === null) continue;
      await recordAudit(tx, {
        actor,
        action: 'attendance.update',
        entity: ENTITY,
        entityId: session.id,
        before: { athleteId, status: before.status },
        after: { athleteId, status: after.status, ...(reopeningId ? { reopeningId } : {}) },
        keyFields: ['athleteId'],
        ip: meta.ip,
      });
    }
    return result;
  });
}

// Adding and removing (M6-D9)

/**
 * `POST /attendance/sessions/:id/athletes`: an athlete the manager may pick (M5-D2: active or on
 * leave, person not deleted) enters the roll call marked present, `added = true`. A removed one
 * comes back the same way, keeping their original `added`.
 */
export async function addAthlete(
  deps: AttendanceDeps,
  actor: Actor,
  sessionId: string,
  athleteId: string,
  meta: RequestMeta,
): Promise<RecordResponse> {
  const now = deps.now();
  return deps.db.transaction(async (tx) => {
    const session = await lockedSession(tx, actor, sessionId, 'attendance.manageAthletes');
    const reopeningId = await ensureMonthOpen(tx, session.date, now);
    const athlete = await shareLockLiveAthlete(tx, athleteId);
    if (!athlete) throw athleteNotFound();
    if (athlete.status === 'inactive') throw athleteInactive();
    const [record] = await lockRecords(tx, session.id, [athleteId]);
    if (record && record.removedAt === null) throw athleteAlreadyInSession();
    const mark = { markedAt: now, markedBy: actor.userId };
    if (record) await restoreRecord(tx, session.id, athleteId, mark);
    else {
      await insertRecords(tx, [
        { sessionId: session.id, athleteId, added: true, status: 'present', ...mark },
      ]);
    }
    await recordAudit(tx, {
      actor,
      action: 'attendance.athlete_add',
      entity: ENTITY,
      entityId: session.id,
      before: record ? { athleteId, status: record.status } : undefined,
      after: { athleteId, status: 'present', ...(reopeningId ? { reopeningId } : {}) },
      keyFields: ['athleteId'],
      ip: meta.ip,
    });
    const [view] = await listedRecords(tx, session, athleteId);
    if (!view) throw new Error('added record is not listed');
    return recordView(view, session.date);
  });
}

/**
 * `POST /attendance/sessions/:id/athletes/:athleteId/remove`: soft removal with a reason (M6-D9).
 * The reason may hold personal details, so the audit records that it was set, never its value.
 * Removing a removed record changes nothing.
 */
export async function removeAthlete(
  deps: AttendanceDeps,
  actor: Actor,
  sessionId: string,
  athleteId: string,
  reason: string,
  meta: RequestMeta,
): Promise<void> {
  const now = deps.now();
  await deps.db.transaction(async (tx) => {
    const session = await lockedSession(tx, actor, sessionId, 'attendance.manageAthletes');
    const reopeningId = await ensureMonthOpen(tx, session.date, now);
    const [record] = await lockRecords(tx, session.id, [athleteId]);
    if (!record || record.personDeleted) throw athleteNotInSession();
    if (record.removedAt !== null) return;
    await removeRecord(tx, session.id, athleteId, {
      removedAt: now,
      removedBy: actor.userId,
      removedReason: reason,
    });
    await recordAudit(tx, {
      actor,
      action: 'attendance.athlete_remove',
      entity: ENTITY,
      entityId: session.id,
      before: { athleteId, reason: null },
      after: { athleteId, reason, ...(reopeningId ? { reopeningId } : {}) },
      keyFields: ['athleteId'],
      sensitiveFields: ['reason'],
      ip: meta.ip,
    });
  });
}
