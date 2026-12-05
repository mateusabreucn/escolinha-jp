import {
  can,
  monthBounds,
  monthCloseAt,
  monthLastOpenDay,
  monthStatus,
  type Actor,
  type AttendanceStatus,
  type JustificationStatus,
} from '@escolinha/shared';
import type { z } from 'zod';
import type { Db } from '../../db/client.js';
import { forbidden, HttpError } from '../../http/errors.js';
import { recordAudit } from '../audit/audit.service.js';
import type { DbExecutor } from '../auth/auth.repository.js';
import type { RequestMeta } from '../trainings/trainings.service.js';
import {
  closeActiveReopening,
  decidedAfterCloseChanges,
  insertReopening,
  lockUnclosedReopening,
  markReopeningClosed,
  reopeningChanges,
  reopeningsOf,
  type ChangeRow,
} from './months.repository.js';
import type { attendanceMonthChangeSchema, attendanceMonthSchema } from './months.schemas.js';

export interface MonthsDeps {
  db: Db;
  now: () => Date;
}

type MonthView = z.input<typeof attendanceMonthSchema>;
type ChangeView = z.input<typeof attendanceMonthChangeSchema>;

/** Audit entity of reopen and close (labels in `packages/shared/src/audit/labels.ts`). */
const ENTITY = 'attendance_month';

/** How long a reopening lasts unless "Fechar mês" ends it first (M6-D12). */
export const REOPENING_DAYS = 7;
const DAY_MS = 86_400_000;

const monthStillOpen = () =>
  new HttpError(
    409,
    'attendance_month_open',
    'Este mês ainda está aberto. Só é possível reabrir um mês depois do fechamento.',
  );
const alreadyReopened = () =>
  new HttpError(
    409,
    'attendance_month_already_reopened',
    'Este mês já está reaberto. Feche a reabertura atual antes de reabrir de novo.',
  );
const notReopened = () =>
  new HttpError(409, 'attendance_month_not_reopened', 'Este mês não está reaberto.');

/** The stored first day of a month (`YYYY-MM`): every reopening row names its month this way. */
const firstDayOf = (month: string) => monthBounds(month).firstDay;

// The view

const personOf = (userId: string | null, fullName: string | null) =>
  userId === null ? null : { userId, fullName: fullName ?? '' };

function changeView(row: ChangeRow): ChangeView | null {
  const common = {
    at: row.createdAt.toISOString(),
    author: personOf(row.authorId, row.authorName),
    athlete: { id: row.athleteId, fullName: row.athleteName },
  };
  if (row.action.startsWith('attendance.')) {
    if (row.sessionDate === null) return null;
    return {
      kind: 'attendance',
      action: row.action as Extract<ChangeView, { kind: 'attendance' }>['action'],
      ...common,
      date: row.sessionDate,
      before: row.statusBefore as AttendanceStatus | null,
      after: row.statusAfter as AttendanceStatus | null,
    };
  }
  if (row.fromDate === null || row.toDate === null) return null;
  return {
    kind: 'justification',
    action: row.action as Extract<ChangeView, { kind: 'justification' }>['action'],
    ...common,
    fromDate: row.fromDate,
    toDate: row.toDate,
    before: row.statusBefore as JustificationStatus | null,
    after: row.statusAfter as JustificationStatus | null,
  };
}

/** Only changes of athletes whose report row the caller may see (M6-D19). */
function visibleChanges(actor: Actor, rows: readonly ChangeRow[]): ChangeView[] {
  return rows
    .filter((row) => can(actor, 'attendance.report', { kind: 'athlete', athleteId: row.athleteId }))
    .map(changeView)
    .filter((change) => change !== null);
}

const throughReopening = (row: ChangeRow, id: string) =>
  row.reopeningId === id || (Array.isArray(row.reopeningIds) && row.reopeningIds.includes(id));

async function monthView(
  db: DbExecutor,
  actor: Actor,
  month: string,
  now: Date,
): Promise<MonthView> {
  const reopenings = await reopeningsOf(db, firstDayOf(month));
  const [changes, decidedAfterClose] = await Promise.all([
    reopeningChanges(
      db,
      reopenings.map(({ row }) => row.id),
    ),
    decidedAfterCloseChanges(db, month),
  ]);
  const unclosed = reopenings.find(({ row }) => row.closedAt === null)?.row ?? null;
  const status = monthStatus(month, now, unclosed);
  return {
    month,
    status,
    closeDate: monthLastOpenDay(month),
    reopenings: reopenings.map(({ row, reopenerName, closerName }) => ({
      id: row.id,
      reason: row.reason,
      reopenedAt: row.reopenedAt.toISOString(),
      reopenedBy: { userId: row.reopenedBy, fullName: reopenerName },
      closesAt: row.closesAt.toISOString(),
      closedAt: row.closedAt?.toISOString() ?? null,
      closedBy: personOf(row.closedBy, closerName),
      active: status === 'reopened' && row.id === unclosed?.id,
      changes: visibleChanges(
        actor,
        changes.filter((change) => throughReopening(change, row.id)),
      ),
    })),
    decidedAfterClose: visibleChanges(actor, decidedAfterClose),
  };
}

// Routes

/**
 * `GET /attendance/months/:month`. The status and the reopenings (who, when, why) open to whoever
 * opens the report (staff and coaches, `attendance.report { kind: 'report' }`); family gets 403.
 * The changes are kept per athlete, as the report rows (M6-D19).
 */
export async function readMonth(deps: MonthsDeps, actor: Actor, month: string): Promise<MonthView> {
  if (!can(actor, 'attendance.report', { kind: 'report' })) throw forbidden();
  return monthView(deps.db, actor, month, deps.now());
}

/**
 * `POST /attendance/months/:month/reopen` (M6-D12): management and admin, a closed month only (409
 * `attendance_month_open`), one active reopening at a time (409
 * `attendance_month_already_reopened`). A reopening that expired without "Fechar mês" still has
 * `closed_at` null and would block the partial unique index: it is closed in the same transaction
 * at its own `closes_at`, with `closed_by` null (nobody closed it; it ended on its own). Locking it
 * for update waits for writes still holding its share lock. Lasts `REOPENING_DAYS`.
 */
export async function reopenMonth(
  deps: MonthsDeps,
  actor: Actor,
  month: string,
  reason: string,
  meta: RequestMeta,
): Promise<MonthView> {
  if (!can(actor, 'attendanceMonths.reopen')) throw forbidden();
  const now = deps.now();
  if (now < monthCloseAt(month)) throw monthStillOpen();
  const firstDay = firstDayOf(month);
  await deps.db.transaction(async (tx) => {
    const unclosed = await lockUnclosedReopening(tx, firstDay);
    if (unclosed && unclosed.closesAt > now) throw alreadyReopened();
    if (unclosed) {
      await markReopeningClosed(tx, unclosed.id, { closedAt: unclosed.closesAt, closedBy: null });
    }
    const closesAt = new Date(now.getTime() + REOPENING_DAYS * DAY_MS);
    const created = await insertReopening(tx, {
      month: firstDay,
      reason,
      reopenedBy: actor.userId,
      reopenedAt: now,
      closesAt,
    });
    // Another reopening committed between the lock and the insert.
    if (!created) throw alreadyReopened();
    await recordAudit(tx, {
      actor,
      action: 'attendance.month_reopen',
      entity: ENTITY,
      entityId: created.id,
      after: {
        month,
        reason,
        closesAt: closesAt.toISOString(),
        ...(unclosed ? { expiredReopeningId: unclosed.id } : {}),
      },
      ip: meta.ip,
    });
  });
  return monthView(deps.db, actor, month, now);
}

/**
 * `POST /attendance/months/:month/close` ("Fechar mês", M6-D12): management and admin end the
 * active reopening with an UPDATE of its row, which waits for the writes that share-lock it, so a
 * write in progress lands inside the reopening and a later one finds the month closed. 409
 * `attendance_month_not_reopened` when the month has no active reopening.
 */
export async function closeMonth(
  deps: MonthsDeps,
  actor: Actor,
  month: string,
  meta: RequestMeta,
): Promise<void> {
  if (!can(actor, 'attendanceMonths.close')) throw forbidden();
  const now = deps.now();
  await deps.db.transaction(async (tx) => {
    const closed = await closeActiveReopening(tx, firstDayOf(month), {
      now,
      closedBy: actor.userId,
    });
    if (!closed) throw notReopened();
    await recordAudit(tx, {
      actor,
      action: 'attendance.month_close',
      entity: ENTITY,
      entityId: closed.id,
      before: { month, closedAt: null },
      after: { month, closedAt: now.toISOString() },
      keyFields: ['month'],
      ip: meta.ip,
    });
  });
}
