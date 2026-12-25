import {
  attendanceJustificationBodySchema,
  can,
  isMonthOpen,
  justificationPeriodErrors,
  justificationPeriodMonths,
  justificationSubmitOutcome,
  localDay,
  monthCloseAt,
  monthOf,
  type Actor,
  type AttendanceJustificationRef,
  type JustificationPeriodError,
} from '@escolinha/shared';
import type { z } from 'zod';
import type { Db } from '../../db/client.js';
import { forbidden, HttpError, notFound, rateLimited } from '../../http/errors.js';
import { recordAudit } from '../audit/audit.service.js';
import type { ReloadActor } from '../auth/auth.plugin.js';
import type { DbExecutor, DbTransaction } from '../auth/auth.repository.js';
import type { SubmissionSlots } from '../enrollments/enrollments.upload.js';
import type { FilesApi } from '../files/files.plugin.js';
import type { StoredFile } from '../files/files.service.js';
import type { RequestMeta } from '../trainings/trainings.service.js';
import { shareLockLiveAthlete } from './attendance.repository.js';
import { lockedMonthState, monthClosed } from './month-gate.js';
import {
  findJustification,
  findLiveAthlete,
  insertJustification,
  justificationViews,
  lockJustification,
  openReopenings,
  updateJustification,
  type JustificationRow,
  type JustificationView,
} from './justifications.repository.js';
import type {
  attendanceJustificationListSchema,
  attendanceJustificationSchema,
  DecisionBody,
} from './justifications.schemas.js';
import { invalidJustification, type JustificationUpload } from './justifications.upload.js';

export interface JustificationsDeps {
  db: Db;
  /** The server clock: today in Rio Verde, the month gate, submission and decision times. */
  now: () => Date;
  /** Checked uploads (M4-D5), after this module's `can()`. */
  files: Pick<FilesApi, 'prepareUpload' | 'storePrepared' | 'discardUpload'>;
  /** Justifications being read and stored right now, across every user. */
  uploadSlots: SubmissionSlots;
}

type JustificationResponse = z.input<typeof attendanceJustificationSchema>;
type JustificationList = z.input<typeof attendanceJustificationListSchema>;

/** Audit entity (labels in `packages/shared/src/audit/labels.ts`). */
const ENTITY = 'attendance_justification';

// Errors: pt-BR, and never a reason, a note or a file name (health tier).

const athleteNotFound = () => notFound('athlete_not_found', 'Atleta não encontrado.');
const justificationNotFound = () =>
  notFound('justification_not_found', 'Justificativa não encontrada.');
const fileNotFound = () =>
  notFound('justification_file_not_found', 'Esta justificativa não tem arquivo anexado.');
const justificationDecided = () =>
  new HttpError(
    409,
    'justification_decided',
    'Esta justificativa já foi avaliada e não pode mais ser cancelada.',
  );
const justificationCancelled = () =>
  new HttpError(
    409,
    'justification_cancelled',
    'Esta justificativa foi cancelada e não pode mais ser avaliada nem cancelada.',
  );

const PERIOD_MESSAGES: Record<Exclude<JustificationPeriodError, 'month_closed'>, string> = {
  invalid_date: 'Informe datas válidas.',
  to_before_from: 'A data final não pode ser anterior à data inicial.',
  period_too_long: 'Uma justificativa cobre no máximo 31 dias.',
  too_far_ahead: 'A data final pode ser no máximo 60 dias depois de hoje.',
};

const invalidPeriod = (errors: Exclude<JustificationPeriodError, 'month_closed'>[]) =>
  new HttpError(
    400,
    'invalid_justification_period',
    errors.map((error) => PERIOD_MESSAGES[error]).join(' '),
  );

// Access

const refOf = (row: JustificationRow): AttendanceJustificationRef => ({
  justificationId: row.id,
  athleteId: row.athleteId,
  status: row.status,
  submittedBy: row.submittedBy,
});

/**
 * Locks the justification and checks that the caller may read it (M6-D19). A missing one, one of
 * an athlete whose person was deleted (M6-D25) and one the caller may not read all answer the same
 * 404, before any status or permission check, so its existence never leaks.
 */
async function lockedReadable(
  tx: DbTransaction,
  actor: Actor,
  id: string,
): Promise<JustificationRow> {
  const row = await lockJustification(tx, id);
  if (!row || !(await shareLockLiveAthlete(tx, row.athleteId))) throw justificationNotFound();
  if (!can(actor, 'attendanceJustifications.read', refOf(row))) throw justificationNotFound();
  return row;
}

// Months (M6-D11, D12)

/** Every month of the justification's period. Stored periods are always valid (CHECKs). */
const monthsOf = (row: Pick<JustificationRow, 'fromDate' | 'toDate'>) =>
  justificationPeriodMonths(row.fromDate, row.toDate);

/**
 * Each month's state for a write about to happen, under the month gate's lock: the closed ones, and
 * the reopenings the write goes through, which its audit row records (M6-D10, D12).
 */
async function lockedMonths(
  tx: DbTransaction,
  months: readonly string[],
  now: Date,
): Promise<{ closed: string[]; reopeningIds: string[] }> {
  const closed: string[] = [];
  const reopeningIds: string[] = [];
  for (const month of months) {
    const state = await lockedMonthState(tx, month, now);
    if (!state.open) closed.push(month);
    else if (state.reopeningId !== null) reopeningIds.push(state.reopeningId);
  }
  return { closed, reopeningIds };
}

/** The months, among `months`, that take writes at `now`, without locking anything (display). */
async function openMonthsAt(
  db: DbExecutor,
  months: readonly string[],
  now: Date,
): Promise<Set<string>> {
  const open = new Set(months.filter((month) => now < monthCloseAt(month)));
  const closed = [...new Set(months.filter((month) => !open.has(month)))];
  const reopenings = await openReopenings(
    db,
    closed.map((month) => `${month}-01`),
  );
  for (const month of closed) {
    const reopening = reopenings.find((row) => monthOf(row.month) === month) ?? null;
    if (isMonthOpen(month, now, reopening)) open.add(month);
  }
  return open;
}

// Views

/**
 * The response for `actor`, with the flags the panel cannot compute (it has no coached list):
 * `canDecide` also needs every month open for a decided one (M6-D11), `canCancel` is the rule.
 */
function toResponse(
  actor: Actor,
  view: JustificationView,
  openMonths: ReadonlySet<string>,
): JustificationResponse {
  const { row } = view;
  const ref = refOf(row);
  const monthsAllow =
    row.status === 'pending' || monthsOf(row).every((month) => openMonths.has(month));
  return {
    id: row.id,
    athlete: { id: row.athleteId, fullName: view.athleteName },
    fromDate: row.fromDate,
    toDate: row.toDate,
    reason: row.reason,
    status: row.status,
    submittedAt: row.submittedAt.toISOString(),
    submittedBy: { userId: row.submittedBy, fullName: view.submitterName },
    decidedAt: row.decidedAt?.toISOString() ?? null,
    decidedBy:
      row.decidedBy === null ? null : { userId: row.decidedBy, fullName: view.deciderName ?? '' },
    decisionNote: row.decisionNote,
    file: view.file,
    canDecide: monthsAllow && can(actor, 'attendanceJustifications.decide', ref),
    canCancel: can(actor, 'attendanceJustifications.cancel', ref),
  };
}

async function responses(
  db: DbExecutor,
  actor: Actor,
  views: JustificationView[],
  now: Date,
): Promise<JustificationResponse[]> {
  const decided = views.filter((view) => view.row.status !== 'pending');
  const openMonths = await openMonthsAt(
    db,
    decided.flatMap((view) => monthsOf(view.row)),
    now,
  );
  return views.map((view) => toResponse(actor, view, openMonths));
}

async function responseOf(
  db: DbExecutor,
  actor: Actor,
  id: string,
  now: Date,
): Promise<JustificationResponse> {
  const [view] = await justificationViews(db, { id }, 'newest');
  if (!view) throw new Error('the justification just written is gone');
  const [response] = await responses(db, actor, [view], now);
  return response as JustificationResponse;
}

// Submit (M6-D14)

/**
 * `POST /athletes/:id/attendance/justifications`. The permission is checked before a byte of the
 * body is read, and an upload slot is taken after it (a 429 never stands in for a 404).
 * `checkSubmission` then answers every refusal that does not depend on the file, and only after
 * it is the file processed, outside any transaction (DEV-359). The transaction that stores it
 * runs `checkSubmission` again, for the caller, the athlete and the months as they are after the
 * wait, so a refused request stores nothing. The status comes from `justificationSubmitOutcome`:
 * `accepted` at once, decided by its author, for a decider; `pending` otherwise.
 */
export async function submitJustification(
  deps: JustificationsDeps,
  actor: Actor,
  athleteId: string,
  readUpload: () => Promise<JustificationUpload>,
  reloadActor: ReloadActor,
  meta: RequestMeta,
): Promise<JustificationResponse> {
  const athlete = await findLiveAthlete(deps.db, athleteId);
  if (!athlete || !can(actor, 'attendanceJustifications.submit', { athleteId: athlete })) {
    throw athleteNotFound();
  }
  if (!deps.uploadSlots.tryAcquire()) throw rateLimited();
  try {
    // Read before the transaction: a slow upload never holds a connection or a lock.
    const upload = await readUpload();
    const parsed = attendanceJustificationBodySchema.safeParse(upload.fields);
    if (!parsed.success) {
      const onDates = parsed.error.issues.every((issue) =>
        ['fromDate', 'toDate'].includes(String(issue.path[0])),
      );
      throw onDates && upload.fields.reason !== undefined
        ? invalidPeriod(['invalid_date'])
        : invalidJustification();
    }
    return await storeJustification(deps, reloadActor, athlete, parsed.data, upload.file, meta);
  } finally {
    deps.uploadSlots.release();
  }
}

type SubmissionFields = z.output<typeof attendanceJustificationBodySchema>;

/**
 * What must hold for a justification to be sent, under the locks of `tx`: the session, the live
 * athlete, the permission, the period and its open months (400 `invalid_justification_period` or
 * 409 `attendance_month_closed`). The share lock keeps the athlete from being deleted while `tx`
 * commits. The audit records the reopenings it goes through.
 */
async function checkSubmission(
  tx: DbTransaction,
  reloadActor: ReloadActor,
  athleteId: string,
  { fromDate, toDate }: SubmissionFields,
  now: Date,
) {
  const actor = await reloadActor(tx);
  if (!(await shareLockLiveAthlete(tx, athleteId))) throw athleteNotFound();
  const outcome = justificationSubmitOutcome(actor, { athleteId });
  if (outcome === 'denied') throw athleteNotFound();

  const months = justificationPeriodMonths(fromDate, toDate);
  const { closed, reopeningIds } = await lockedMonths(tx, months, now);
  const openMonths = months.filter((month) => !closed.includes(month));
  const errors = justificationPeriodErrors(fromDate, toDate, localDay(now), openMonths);
  const periodErrors = errors.filter((error) => error !== 'month_closed');
  if (periodErrors.length > 0) throw invalidPeriod(periodErrors);
  const [firstClosed] = closed;
  if (firstClosed !== undefined) throw monthClosed(firstClosed);
  return { actor, outcome, reopeningIds };
}

async function storeJustification(
  deps: JustificationsDeps,
  reloadActor: ReloadActor,
  athleteId: string,
  fields: SubmissionFields,
  file: JustificationUpload['file'],
  meta: RequestMeta,
): Promise<JustificationResponse> {
  const check = (tx: DbTransaction, now: Date) =>
    checkSubmission(tx, reloadActor, athleteId, fields, now);
  if (file) await deps.db.transaction((tx) => check(tx, deps.now()));
  const upload = file ? await deps.files.prepareUpload(file, 'attendance_justification') : null;

  // Read after the wait: the month may have closed meanwhile.
  const now = deps.now();
  let stored: StoredFile | undefined;
  const save = async (tx: DbTransaction) => {
    const { actor, outcome, reopeningIds } = await check(tx, now);
    const { fromDate, toDate, reason } = fields;
    if (upload) stored = await deps.files.storePrepared(tx, upload, actor.userId);
    const accepted = outcome === 'accepted';
    const created = await insertJustification(tx, {
      athleteId,
      fromDate,
      toDate,
      reason,
      fileId: stored?.id ?? null,
      status: outcome,
      submittedBy: actor.userId,
      submittedAt: now,
      decidedBy: accepted ? actor.userId : null,
      decidedAt: accepted ? now : null,
    });
    await recordAudit(tx, {
      actor,
      action: 'attendance_justification.submit',
      entity: ENTITY,
      entityId: created,
      after: {
        athleteId,
        fromDate,
        toDate,
        reason,
        status: outcome,
        fileId: stored?.id ?? null,
        ...(reopeningIds.length > 0 ? { reopeningIds } : {}),
      },
      sensitiveFields: ['reason'],
      ip: meta.ip,
    });
    return { id: created, actor };
  };
  let saved: Awaited<ReturnType<typeof save>>;
  try {
    saved = await deps.db.transaction(save);
  } catch (error) {
    if (stored !== undefined) await deps.files.discardUpload(stored).catch(() => undefined);
    throw error;
  }
  return responseOf(deps.db, saved.actor, saved.id, now);
}

// Reads (M6-D19)

/** `GET /athletes/:id/attendance/justifications`: every one of the athlete, newest first. */
export async function listAthleteJustifications(
  deps: JustificationsDeps,
  actor: Actor,
  athleteId: string,
): Promise<JustificationList> {
  const athlete = await findLiveAthlete(deps.db, athleteId);
  if (!athlete || !can(actor, 'attendanceJustifications.read', { athleteId: athlete })) {
    throw athleteNotFound();
  }
  const views = await justificationViews(deps.db, { athleteId: athlete }, 'newest');
  return { justifications: await responses(deps.db, actor, views, deps.now()) };
}

/**
 * `GET /attendance/justifications?status=pending`: the decider's queue, oldest first. It belongs to
 * the report screen (M6 spec §4.2), so who opens the report opens it (staff and coaches, 403 to
 * anyone else); then only the rows the caller may decide are kept, so a coach sees the athletes
 * they coach and nothing else (M6-D19).
 */
export async function justificationQueue(
  deps: JustificationsDeps,
  actor: Actor,
  status: 'pending',
): Promise<JustificationList> {
  if (!can(actor, 'attendance.report', { kind: 'report' })) throw forbidden();
  const views = (await justificationViews(deps.db, { status }, 'oldest')).filter((view) =>
    can(actor, 'attendanceJustifications.decide', refOf(view.row)),
  );
  return { justifications: await responses(deps.db, actor, views, deps.now()) };
}

// Decide (M6-D11, D14)

/**
 * `POST /attendance/justifications/:id/decision`. Order: not readable → 404; cancelled → 409
 * `justification_cancelled`; not a decider → 403. A pending one is decided whatever its months:
 * every submission passed the month gate, so it was sent in time (M6-D11); the audit marks a
 * decision made with a month closed as `afterClose` for the month's change list (M6-D12). A
 * decided one is decided again only while every month of its period is open (409
 * `attendance_month_closed`). The months' reopenings stay share-locked until it commits.
 */
export async function decideJustification(
  deps: JustificationsDeps,
  actor: Actor,
  id: string,
  body: DecisionBody,
  meta: RequestMeta,
): Promise<JustificationResponse> {
  const now = deps.now();
  await deps.db.transaction(async (tx) => {
    const row = await lockedReadable(tx, actor, id);
    if (row.status === 'cancelled') throw justificationCancelled();
    if (!can(actor, 'attendanceJustifications.decide', refOf(row))) throw forbidden();

    const { closed, reopeningIds } = await lockedMonths(tx, monthsOf(row), now);
    const [firstClosed] = closed;
    if (firstClosed !== undefined && row.status !== 'pending') throw monthClosed(firstClosed);

    const note = body.note ?? null;
    await updateJustification(tx, row.id, {
      status: body.decision,
      decidedBy: actor.userId,
      decidedAt: now,
      decisionNote: note,
    });
    const key = { athleteId: row.athleteId, fromDate: row.fromDate, toDate: row.toDate };
    await recordAudit(tx, {
      actor,
      action: 'attendance_justification.decide',
      entity: ENTITY,
      entityId: row.id,
      before: { ...key, status: row.status, note: row.decisionNote },
      after: {
        ...key,
        status: body.decision,
        note,
        // The months that were closed, so each month's "decididas após o fechamento" finds it.
        ...(closed.length > 0 ? { afterClose: true, closedMonths: closed } : {}),
        ...(reopeningIds.length > 0 ? { reopeningIds } : {}),
      },
      keyFields: ['athleteId', 'fromDate', 'toDate'],
      sensitiveFields: ['note'],
      ip: meta.ip,
    });
  });
  return responseOf(deps.db, actor, id, now);
}

// Cancel (M6-D14)

/**
 * `DELETE /attendance/justifications/:id`. Order: not readable → 404 (so a submitter who no longer
 * reads the athlete, an unlinked guardian or an ex-coach, gets 404); accepted or refused → 409
 * `justification_decided`; cancelled → 409 `justification_cancelled`; not the submitter → 403. A
 * pending justification never changes attendance (M6-D15), so no month gate applies.
 */
export async function cancelJustification(
  deps: JustificationsDeps,
  actor: Actor,
  id: string,
  meta: RequestMeta,
): Promise<void> {
  await deps.db.transaction(async (tx) => {
    const row = await lockedReadable(tx, actor, id);
    if (row.status === 'accepted' || row.status === 'refused') throw justificationDecided();
    if (row.status === 'cancelled') throw justificationCancelled();
    if (!can(actor, 'attendanceJustifications.cancel', refOf(row))) throw forbidden();
    await updateJustification(tx, row.id, {
      status: 'cancelled',
      decidedBy: null,
      decidedAt: null,
      decisionNote: null,
    });
    await recordAudit(tx, {
      actor,
      action: 'attendance_justification.cancel',
      entity: ENTITY,
      entityId: row.id,
      before: { athleteId: row.athleteId, status: row.status },
      after: { athleteId: row.athleteId, status: 'cancelled' },
      keyFields: ['athleteId'],
      ip: meta.ip,
    });
  });
}

// File (M4-D4)

/**
 * `GET /attendance/justifications/:id/file`: the file id, after the same read check as the
 * justification. Streamed by the files module, never a signed or public URL (M4-D4). Unknown and
 * unreadable answer the same 404 `justification_not_found`.
 */
export async function justificationFileId(
  deps: JustificationsDeps,
  actor: Actor,
  id: string,
): Promise<string> {
  const row = await findJustification(deps.db, id);
  if (!row || !(await findLiveAthlete(deps.db, row.athleteId))) throw justificationNotFound();
  if (!can(actor, 'attendanceJustifications.read', refOf(row))) throw justificationNotFound();
  if (row.fileId === null) throw fileNotFound();
  return row.fileId;
}
