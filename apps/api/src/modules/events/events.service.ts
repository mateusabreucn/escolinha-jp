import { Readable } from 'node:stream';
import {
  attendanceToggleOpen,
  can,
  eventDays,
  eventLastDayEnded,
  eventProblem,
  joinProblem,
  rsvpAnswersAs,
  rsvpProblem,
  startOfLocalDay,
  travelAuthorizationRequired,
  type Actor,
  type DocumentStatus,
  type EventBody,
  type EventCancelBody,
  type EventRef,
  type EventType,
  type EventUpdate,
  type ParticipationRef,
} from '@escolinha/shared';
import type { Db } from '../../db/client.js';
import { forbidden, HttpError, notFound, rateLimited } from '../../http/errors.js';
import { diffChanges, recordAudit } from '../audit/audit.service.js';
import type { DbExecutor, DbTransaction } from '../auth/auth.repository.js';
import { ensureMonthOpen } from '../attendance/month-gate.js';
import type { SubmissionSlots } from '../enrollments/enrollments.upload.js';
import type { ReadFile } from '../files/files.multipart.js';
import type { FilesApi } from '../files/files.plugin.js';
import { defaultTravelTemplateFileId, templateMissing } from '../settings/settings.service.js';
import type { SiteRevalidator } from '../site/revalidate.js';
import type { RequestMeta } from '../trainings/trainings.service.js';
import {
  attendanceSessionDates,
  categoryIdsOf,
  deleteEvent,
  existingCategoryIds,
  familyAthletes,
  fileSummary,
  findEvent,
  hasAttendanceSessions,
  hasParticipations,
  insertEvent,
  insertParticipations,
  latestAuthorizationCounts,
  latestAuthorizationStatuses,
  listEventsBetween,
  lockEvent,
  markSeen,
  participantCounts,
  participationsOf,
  replaceEventCategories,
  rollCallAthletesWithoutParticipation,
  updateEvent,
  type EventLock,
  type EventRow,
  type FamilyAthleteRow,
  type NewEventRow,
  type OwnParticipationRow,
} from './events.repository.js';
import type {
  EventDetail,
  EventFullView,
  EventListItem,
  EventOwnAthlete,
} from './events.schemas.js';

export interface EventsDeps {
  db: Db;
  now: () => Date;
  files: Pick<FilesApi, 'storeUpload'>;
  /** Caps the templates read into memory at once, like the other uploads. */
  uploadSlots: SubmissionSlots;
  siteRevalidator: SiteRevalidator;
}

const ENTITY = 'event';

/** The same answer for an event that does not exist and one the caller may not see (M7-D4). */
export const eventNotFound = () => notFound('event_not_found', 'Evento não encontrado.');
export const eventCancelled = () =>
  new HttpError(409, 'event_cancelled', 'Este evento foi cancelado.');

const PROBLEM_MESSAGES: Record<NonNullable<ReturnType<typeof eventProblem>>, string> = {
  invalid_event_period: 'O evento deve terminar depois de começar.',
  event_too_long: 'Um evento pode durar no máximo 14 dias.',
  level_only_for_competitions: 'Nível e organizador são só para competições.',
  website_requires_open_event: 'Só eventos abertos podem aparecer no site.',
};

/** The athletes the actor acts for: themself and every linked athlete. */
export const actedFor = (actor: Actor): string[] => [
  ...new Set([...actor.derived.athleteIds, ...actor.derived.guardianOfAthleteIds]),
];

/** The loaded event as the rules take it, with the actor's own participants. */
export function refOf(row: EventRow, own: readonly OwnParticipationRow[]): EventRef {
  return {
    eventId: row.id,
    access: row.access,
    cancelled: row.cancelledAt !== null,
    participantAthleteIds: own.filter((p) => p.eventId === row.id).map((p) => p.athleteId),
  };
}

export interface VisibleEvent {
  row: EventRow;
  ref: EventRef;
  own: OwnParticipationRow[];
}

/**
 * Loads the event and checks `events.read` on it: 404 when it does not exist or the caller may not
 * see it (an exclusive event without a participation of their athlete). With a transaction, the
 * row is locked first, `FOR UPDATE` unless `lock` says `share` (see `EventLock`).
 */
export async function visibleEvent(
  db: DbExecutor,
  actor: Actor,
  id: string,
  tx?: DbTransaction,
  lock: EventLock = 'update',
): Promise<VisibleEvent> {
  const row = tx ? await lockEvent(tx, id, lock) : await findEvent(db, id);
  if (!row) throw eventNotFound();
  const own = await participationsOf(db, [id], actedFor(actor));
  const ref = refOf(row, own);
  if (!can(actor, 'events.read', ref)) throw eventNotFound();
  return { row, ref, own };
}

/**
 * A visible event the actor manages (403 for a coach or family that sees it), locked. The checks
 * run once without the lock, so a caller who may not change the event never holds its row lock,
 * and again under the lock, on the row as it is then.
 */
async function managedEvent(tx: DbTransaction, actor: Actor, id: string): Promise<VisibleEvent> {
  await visibleEvent(tx, actor, id);
  if (!can(actor, 'events.manage')) throw forbidden();
  return visibleEvent(tx, actor, id, tx);
}

const iso = (date: Date | null) => date?.toISOString() ?? null;

/** What the audit log records of an event: every field a manager sets, never a person. */
function auditSnapshot(row: EventRow, categoryIds: readonly string[]): Record<string, unknown> {
  return {
    title: row.title,
    type: row.type,
    access: row.access,
    startsAt: iso(row.startsAt),
    endsAt: iso(row.endsAt),
    location: row.locationText,
    city: row.city,
    state: row.state,
    level: row.level,
    organizerName: row.organizerName,
    description: row.description,
    infoUrl: row.infoUrl,
    resultsUrl: row.resultsUrl,
    showOnWebsite: row.showOnWebsite,
    countsForAttendance: row.countsForAttendance,
    requiresTravelAuthorization: row.requiresTravelAuthorization,
    authorizationTemplateFileId: row.authorizationTemplateFileId,
    cancelledAt: iso(row.cancelledAt),
    cancelReason: row.cancelReason,
    categoryIds: [...categoryIds],
  };
}

/** The fields of the list row and of every view, without the count. */
export function eventFields(row: EventRow) {
  return {
    id: row.id,
    title: row.title,
    type: row.type,
    access: row.access,
    startsAt: row.startsAt.toISOString(),
    endsAt: row.endsAt.toISOString(),
    location: row.locationText,
    city: row.city,
    state: row.state,
    countsForAttendance: row.countsForAttendance,
    requiresTravelAuthorization: row.requiresTravelAuthorization,
    cancelledAt: iso(row.cancelledAt),
  };
}

const listItem = (
  row: EventRow,
  participantCount: number | null,
  authorizationsToReview: number | null,
): EventListItem => ({
  ...eventFields(row),
  participantCount,
  authorizationsToReview,
});

/** `YYYY-MM` plus one month. */
function nextMonth(month: string): string {
  const [year, number] = month.split('-').map(Number) as [number, number];
  return number === 12 ? `${year + 1}-01` : `${year}-${String(number + 1).padStart(2, '0')}`;
}

/**
 * `GET /events`: the events of a Rio Verde month the caller may see (M7-D4). Every signed-in user
 * may list; each row passes `events.read`, so a family gets open events and the exclusive ones of
 * their athletes only. The participant count goes only to who reads the participant list, the
 * count of authorizations waiting for review only to who reviews them (M7-D12).
 */
export async function listEvents(
  db: Db,
  actor: Actor,
  query: { month: string; type?: EventType | undefined },
): Promise<EventListItem[]> {
  if (!can(actor, 'events.list')) throw forbidden();
  const from = startOfLocalDay(`${query.month}-01`);
  const to = startOfLocalDay(`${nextMonth(query.month)}-01`);
  const rows = await listEventsBetween(db, from, to, query.type);
  const own = await participationsOf(
    db,
    rows.map((row) => row.id),
    actedFor(actor),
  );
  const visible = rows
    .map((row) => ({ row, ref: refOf(row, own) }))
    .filter(({ ref }) => can(actor, 'events.read', ref));
  const counted = visible.filter(({ ref }) => can(actor, 'eventParticipations.readList', ref));
  const counts = await participantCounts(
    db,
    counted.map(({ row }) => row.id),
  );
  const reviews = can(actor, 'travelAuthorizations.reviewQueue');
  const toReview = reviews
    ? await latestAuthorizationCounts(
        db,
        visible.map(({ row }) => row.id),
        'pending',
      )
    : new Map<string, number>();
  return visible.map(({ row, ref }) =>
    listItem(
      row,
      can(actor, 'eventParticipations.readList', ref) ? (counts.get(row.id) ?? 0) : null,
      reviews ? (toReview.get(row.id) ?? 0) : null,
    ),
  );
}

async function detailFields(db: DbExecutor, row: EventRow) {
  const templateAvailable =
    row.authorizationTemplateFileId !== null || (await defaultTravelTemplateFileId(db)) !== null;
  return {
    ...eventFields(row),
    description: row.description,
    infoUrl: row.infoUrl,
    resultsUrl: row.resultsUrl,
    level: row.level,
    organizerName: row.organizerName,
    categoryIds: await categoryIdsOf(db, row.id),
    cancelReason: row.cancelReason,
    templateAvailable,
  };
}

async function fullView(
  db: DbExecutor,
  actor: Actor,
  row: EventRow,
  now: Date,
): Promise<EventFullView> {
  const fields = await detailFields(db, row);
  const own = await participationsOf(db, [row.id], actedFor(actor));
  const count = (await participantCounts(db, [row.id])).get(row.id) ?? 0;
  const template = row.authorizationTemplateFileId
    ? await fileSummary(db, row.authorizationTemplateFileId)
    : undefined;
  const open = row.cancelledAt === null;
  return {
    view: 'full',
    ...fields,
    showOnWebsite: row.showOnWebsite,
    participantCount: count,
    ownTemplate: template
      ? { name: template.name, uploadedAt: template.uploadedAt.toISOString() }
      : null,
    hasApprovedAuthorizations:
      ((await latestAuthorizationCounts(db, [row.id], 'approved')).get(row.id) ?? 0) > 0,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    canEdit: open,
    canCancel: open,
    canDelete: count === 0 && !(await hasAttendanceSessions(db, row.id)),
    canChangeAttendance: open && attendanceToggleOpen(row, now),
    athletes: await ownAthletes(db, actor, row, own, now),
  };
}

/**
 * The athletes the caller acts for on the event, in every view (M7-D4, D5, D7, D11): on an
 * exclusive event only the ones with a participation, on an open one all of them, so "Participar"
 * can be offered. Staff and coaches who are also the athlete or a guardian get them too, and
 * answer in the staff window (`rsvpAnswersAs`). Only a linked guardian uploads an authorization,
 * whatever other role they hold.
 */
async function ownAthletes(
  db: DbExecutor,
  actor: Actor,
  row: EventRow,
  own: readonly OwnParticipationRow[],
  now: Date,
): Promise<EventOwnAthlete[]> {
  const byAthlete = new Map(own.map((participation) => [participation.athleteId, participation]));
  const listed = (await familyAthletes(db, actedFor(actor))).filter(
    (athlete) => row.access === 'open' || byAthlete.has(athlete.id),
  );
  const latest = await latestAuthorizationStatuses(
    db,
    own.map((participation) => participation.id),
  );
  return listed.map((athlete) => {
    const participation = byAthlete.get(athlete.id) ?? null;
    return {
      athleteId: athlete.id,
      name: athlete.name,
      ...athleteStanding(
        actor,
        row,
        athlete,
        participation,
        participation ? latest.get(participation.id) : undefined,
        now,
      ),
    };
  });
}

/**
 * One athlete on one event the caller sees: the participation and what the caller may do for them
 * now ("Participar", "Vou" / "Não vou", "Enviar autorização assinada").
 */
export function athleteStanding(
  actor: Actor,
  row: EventRow,
  athlete: FamilyAthleteRow,
  participation: OwnParticipationRow | null,
  latestStatus: DocumentStatus | undefined,
  now: Date,
): Pick<EventOwnAthlete, 'participation' | 'canJoin' | 'canAnswer' | 'canUpload'> {
  if (participation === null) {
    const canJoin =
      can(actor, 'eventParticipations.join', {
        athleteId: athlete.id,
        eventId: row.id,
        access: row.access,
      }) && joinProblem(row, athlete.status, now) === null;
    return { participation: null, canJoin, canAnswer: false, canUpload: false };
  }
  const ref: ParticipationRef = {
    athleteId: athlete.id,
    eventId: row.id,
    access: row.access,
    participationId: participation.id,
  };
  const answersAs = rsvpAnswersAs(actor, ref);
  const canUpload =
    actor.derived.guardianOfAthleteIds.includes(athlete.id) &&
    can(actor, 'travelAuthorizations.upload', ref) &&
    row.cancelledAt === null &&
    !eventLastDayEnded(row, now) &&
    travelAuthorizationRequired(row, athlete.birthDate, participation.rsvp) &&
    (latestStatus === undefined || latestStatus === 'resubmit_requested');
  return {
    participation: {
      id: participation.id,
      origin: participation.origin,
      rsvp: participation.rsvp,
    },
    canJoin: false,
    canAnswer: answersAs !== null && rsvpProblem(row, answersAs, now) === null,
    canUpload,
  };
}

/** The view of a visible event this caller gets: full, coach or family (§5). */
async function viewFor(
  db: DbExecutor,
  actor: Actor,
  event: VisibleEvent,
  now: Date,
): Promise<EventDetail> {
  if (can(actor, 'events.manage')) return fullView(db, actor, event.row, now);
  const fields = await detailFields(db, event.row);
  const athletes = await ownAthletes(db, actor, event.row, event.own, now);
  if (can(actor, 'eventParticipations.readList', event.ref)) {
    const count = (await participantCounts(db, [event.row.id])).get(event.row.id) ?? 0;
    return {
      view: 'coach',
      ...fields,
      showOnWebsite: event.row.showOnWebsite,
      participantCount: count,
      athletes,
    };
  }
  return { view: 'family', ...fields, athletes };
}

/** `GET /events/:id`: 404 when the event does not exist or the caller may not see it. */
export async function getEvent(deps: EventsDeps, actor: Actor, id: string): Promise<EventDetail> {
  const event = await visibleEvent(deps.db, actor, id);
  return viewFor(deps.db, actor, event, deps.now());
}

const blankToNull = (value: string | null | undefined) =>
  value === undefined ? undefined : value === null || value === '' ? null : value;

/** The columns a body sets; `undefined` leaves a column unchanged on an edit. */
function columnsOf(body: EventUpdate): Partial<NewEventRow> {
  const values: Partial<NewEventRow> = {
    title: body.title,
    type: body.type,
    access: body.access,
    startsAt: body.startsAt === undefined ? undefined : new Date(body.startsAt),
    endsAt: body.endsAt === undefined ? undefined : new Date(body.endsAt),
    locationText: blankToNull(body.location),
    city: blankToNull(body.city),
    state: body.state === undefined ? undefined : (body.state ?? null),
    level: body.level === undefined ? undefined : (body.level ?? null),
    organizerName: blankToNull(body.organizerName),
    description: blankToNull(body.description),
    infoUrl: blankToNull(body.infoUrl),
    resultsUrl: blankToNull(body.resultsUrl),
    showOnWebsite: body.showOnWebsite,
    countsForAttendance: body.countsForAttendance,
    requiresTravelAuthorization: body.requiresTravelAuthorization,
  };
  return Object.fromEntries(Object.entries(values).filter(([, value]) => value !== undefined));
}

/** 400 with the code of the first event rule the (merged) event breaks. */
function checkEventRules(event: Parameters<typeof eventProblem>[0]): void {
  const problem = eventProblem(event);
  if (problem !== null) throw new HttpError(400, problem, PROBLEM_MESSAGES[problem]);
}

async function checkCategories(db: DbExecutor, ids: readonly string[]): Promise<void> {
  const existing = await existingCategoryIds(db, ids);
  if (ids.some((id) => !existing.has(id))) {
    throw new HttpError(400, 'category_not_found', 'Categoria não encontrada.');
  }
}

/**
 * `POST /events` (M7-D2): management and admin. The rules with their own codes answer 400
 * (`event_too_long`, `website_requires_open_event`, `level_only_for_competitions`,
 * `category_not_found`). Audited `event.create`.
 */
export async function createEvent(
  deps: EventsDeps,
  actor: Actor,
  body: EventBody,
  meta: RequestMeta,
): Promise<EventFullView> {
  if (!can(actor, 'events.manage')) throw forbidden();
  checkEventRules(body);
  await checkCategories(deps.db, body.categoryIds);
  const row = await deps.db.transaction(async (tx) => {
    const created = await insertEvent(tx, {
      ...columnsOf(body),
      title: body.title,
      type: body.type,
      startsAt: new Date(body.startsAt),
      endsAt: new Date(body.endsAt),
      createdBy: actor.userId,
    });
    await replaceEventCategories(tx, created.id, body.categoryIds);
    await recordAudit(tx, {
      actor,
      action: 'event.create',
      entity: ENTITY,
      entityId: created.id,
      after: auditSnapshot(created, body.categoryIds),
      ip: meta.ip,
    });
    return created;
  });
  if (row.showOnWebsite) deps.siteRevalidator.notify();
  return fullView(deps.db, actor, row, deps.now());
}

/**
 * 409 `attendance_month_closed` when a day of the event with a roll call is in a closed month
 * (M7-D8, D32): what changes there would change the numbers of that month. A reopening stays
 * share-locked, so "Fechar mês" waits for this write.
 */
async function ensureRollCallMonthsOpen(
  tx: DbTransaction,
  sessionDates: readonly string[],
  now: Date,
): Promise<void> {
  for (const date of sessionDates) await ensureMonthOpen(tx, date, now);
}

/**
 * An open event takes no participation from its roll calls (M6-D9), so turning it exclusive gives
 * `convoked`/`yes` to every athlete with a live record and none (M7-D4, D33): nobody stays in the
 * attendance of an event their family can no longer see. Runs under the event's lock, which
 * roll call adds also take, so none slips in between. Audited `event.convoke`, ids and counts only.
 */
async function convokeRollCallAthletes(
  tx: DbTransaction,
  actor: Actor,
  eventId: string,
  now: Date,
  meta: RequestMeta,
): Promise<void> {
  const athleteIds = await rollCallAthletesWithoutParticipation(tx, eventId);
  const inserted = await insertParticipations(
    tx,
    athleteIds.map((athleteId) => ({
      eventId,
      athleteId,
      origin: 'convoked' as const,
      rsvp: 'yes' as const,
      rsvpBy: actor.userId,
      rsvpAt: now,
      addedBy: actor.userId,
    })),
  );
  if (inserted.length === 0) return;
  await recordAudit(tx, {
    actor,
    action: 'event.convoke',
    entity: ENTITY,
    entityId: eventId,
    after: {
      groupIds: [],
      addedCount: inserted.length,
      skippedCount: 0,
      athleteIds: inserted.map((p) => p.athleteId).sort(),
    },
    ip: meta.ip,
  });
}

/**
 * `PATCH /events/:id`: the fields sent, checked against the merged event (400 as create). Turning
 * an event exclusive clears "Mostrar no site" (M7-D37); athletes without a participation stop
 * seeing it at once (M7-D4), except those with a live roll call record, who get a participation
 * (see `convokeRollCallAthletes`). "Conta na frequência" changes only until the last day ends (409
 * `event_attendance_locked`, M7-D32). A cancelled event answers 409 `event_cancelled`. The event
 * row is locked, so the edit never races a delete, a cancel or a participation being created.
 * Audited `event.update` with before and after. With roll calls: new dates must keep every day
 * that has one (409 `event_has_attendance`, M7-D36), and "Conta na frequência" changes only while
 * their months are open (409 `attendance_month_closed`). Roll call opens lock the event too.
 */
export async function updateEventAs(
  deps: EventsDeps,
  actor: Actor,
  id: string,
  body: EventUpdate,
  meta: RequestMeta,
): Promise<EventFullView> {
  const now = deps.now();
  let shouldRevalidate = false;
  const row = await deps.db.transaction(async (tx) => {
    const { row: before } = await managedEvent(tx, actor, id);
    if (before.cancelledAt !== null) throw eventCancelled();

    const values = columnsOf(body);
    if (body.access === 'exclusive' && body.showOnWebsite === undefined) {
      values.showOnWebsite = false;
    }
    checkEventRules({ ...before, ...values });
    if (body.categoryIds !== undefined) await checkCategories(tx, body.categoryIds);
    const togglesAttendance =
      values.countsForAttendance !== undefined &&
      values.countsForAttendance !== before.countsForAttendance;
    if (togglesAttendance && !attendanceToggleOpen(before, now)) {
      throw new HttpError(
        409,
        'event_attendance_locked',
        '"Conta na frequência" só pode ser alterado até o último dia do evento.',
      );
    }
    const sessionDates = await attendanceSessionDates(tx, id);
    const days = new Set(eventDays({ ...before, ...values }));
    if (sessionDates.some((date) => !days.has(date))) {
      throw new HttpError(
        409,
        'event_has_attendance',
        'Há chamada registrada em um dia que ficaria fora do evento. Mantenha esse dia nas datas.',
      );
    }
    if (togglesAttendance) await ensureRollCallMonthsOpen(tx, sessionDates, now);

    const beforeCategories = await categoryIdsOf(tx, id);
    const after = await updateEvent(tx, id, values);
    if (before.access === 'open' && after.access === 'exclusive') {
      await convokeRollCallAthletes(tx, actor, id, now, meta);
    }
    if (body.categoryIds !== undefined) await replaceEventCategories(tx, id, body.categoryIds);
    // Read back, in the same order as before: the order they were sent in is not a change.
    const afterCategories = await categoryIdsOf(tx, id);

    const snapshotBefore = auditSnapshot(before, beforeCategories);
    const snapshotAfter = auditSnapshot(after, afterCategories);
    if (Object.keys(diffChanges(snapshotBefore, snapshotAfter)).length > 0) {
      await recordAudit(tx, {
        actor,
        action: 'event.update',
        entity: ENTITY,
        entityId: id,
        before: snapshotBefore,
        after: snapshotAfter,
        ip: meta.ip,
      });
    }
    const showChanged = before.showOnWebsite !== after.showOnWebsite;
    const publicFieldsChanged =
      after.showOnWebsite &&
      (before.startsAt.getTime() !== after.startsAt.getTime() ||
        before.endsAt.getTime() !== after.endsAt.getTime() ||
        before.title !== after.title ||
        before.locationText !== after.locationText ||
        before.city !== after.city ||
        before.state !== after.state);
    shouldRevalidate = showChanged || publicFieldsChanged;
    return after;
  });
  if (shouldRevalidate) deps.siteRevalidator.notify();
  return fullView(deps.db, actor, row, now);
}

/**
 * `POST /events/:id/cancel` (M7-D8): final, with a reason; the event stays listed as "Cancelado"
 * and every later write answers 409 `event_cancelled`. Refused while a day with a roll call is in
 * a closed month (409 `attendance_month_closed`). Audited `event.cancel`.
 */
export async function cancelEvent(
  deps: EventsDeps,
  actor: Actor,
  id: string,
  body: EventCancelBody,
  meta: RequestMeta,
): Promise<EventFullView> {
  const now = deps.now();
  let wasOnWebsite = false;
  const row = await deps.db.transaction(async (tx) => {
    const { row: before } = await managedEvent(tx, actor, id);
    if (before.cancelledAt !== null) throw eventCancelled();
    await ensureRollCallMonthsOpen(tx, await attendanceSessionDates(tx, id), now);
    const after = await updateEvent(tx, id, {
      cancelledAt: now,
      cancelledBy: actor.userId,
      cancelReason: body.reason,
    });
    await recordAudit(tx, {
      actor,
      action: 'event.cancel',
      entity: ENTITY,
      entityId: id,
      before: { cancelledAt: iso(before.cancelledAt), cancelReason: before.cancelReason },
      after: { cancelledAt: iso(after.cancelledAt), cancelReason: after.cancelReason },
      ip: meta.ip,
    });
    wasOnWebsite = before.showOnWebsite;
    return after;
  });
  if (wasOnWebsite) deps.siteRevalidator.notify();
  return fullView(deps.db, actor, row, now);
}

/**
 * `DELETE /events/:id` (M7-D8): only an event that never had a participation or a roll call
 * session (409 `event_has_attendance`, then `event_has_participants`; such an event can only be
 * cancelled). Participations hold every other record of an event (authorizations, results), so
 * no foreign key is left behind. Checked under the event's lock: a participation being created
 * at that moment is waited for and counted. Audited `event.delete` with the event as it was.
 */
export async function deleteEventAs(
  deps: EventsDeps,
  actor: Actor,
  id: string,
  meta: RequestMeta,
): Promise<void> {
  let wasOnWebsite = false;
  await deps.db.transaction(async (tx) => {
    const { row } = await managedEvent(tx, actor, id);
    if (await hasAttendanceSessions(tx, id)) {
      throw new HttpError(
        409,
        'event_has_attendance',
        'Este evento tem chamada registrada. Cancele o evento em vez de excluir.',
      );
    }
    if (await hasParticipations(tx, id)) {
      throw new HttpError(
        409,
        'event_has_participants',
        'Este evento tem atletas. Cancele o evento em vez de excluir.',
      );
    }
    const categoryIds = await categoryIdsOf(tx, id);
    await deleteEvent(tx, id);
    await recordAudit(tx, {
      actor,
      action: 'event.delete',
      entity: ENTITY,
      entityId: id,
      before: auditSnapshot(row, categoryIds),
      ip: meta.ip,
    });
    wasOnWebsite = row.showOnWebsite;
  });
  if (wasOnWebsite) deps.siteRevalidator.notify();
}

/**
 * `PUT /events/:id/template` (M7-D11): the event's own blank authorization term (PDF, 10 MB),
 * replacing the previous one (whose file stays stored). Management and admin, not on a cancelled
 * event. The checks run before the body is read; 429 when every upload slot is taken. Audited
 * `event.update` with the file id.
 */
export async function putEventTemplate(
  deps: EventsDeps,
  actor: Actor,
  id: string,
  readFile: () => Promise<ReadFile>,
  meta: RequestMeta,
): Promise<EventFullView> {
  await deps.db.transaction(async (tx) => {
    const { row } = await managedEvent(tx, actor, id);
    if (row.cancelledAt !== null) throw eventCancelled();
  });
  if (!deps.uploadSlots.tryAcquire()) throw rateLimited();
  let row: EventRow;
  try {
    // Read before the transaction: a slow upload never holds a connection or the event's lock.
    const file = await readFile();
    row = await deps.db.transaction(async (tx) => {
      const { row: before } = await managedEvent(tx, actor, id);
      if (before.cancelledAt !== null) throw eventCancelled();
      const stored = await deps.files.storeUpload(
        tx,
        { file: Readable.from(file.bytes), filename: file.filename },
        { kind: 'event_authorization_template', uploadedBy: actor.userId },
      );
      const after = await updateEvent(tx, id, { authorizationTemplateFileId: stored.id });
      await recordAudit(tx, {
        actor,
        action: 'event.update',
        entity: ENTITY,
        entityId: id,
        before: { authorizationTemplateFileId: before.authorizationTemplateFileId },
        after: { authorizationTemplateFileId: after.authorizationTemplateFileId },
        ip: meta.ip,
      });
      return after;
    });
  } finally {
    deps.uploadSlots.release();
  }
  return fullView(deps.db, actor, row, deps.now());
}

/**
 * `GET /events/:id/template`: the file to stream, the event's own or the default from the
 * settings (M7-D11), to anyone who sees the event; 404 `template_missing` when there is none.
 */
export async function eventTemplateFileId(db: Db, actor: Actor, id: string): Promise<string> {
  const { row, ref } = await visibleEvent(db, actor, id);
  if (!can(actor, 'events.readTemplate', ref)) throw eventNotFound();
  const fileId = row.authorizationTemplateFileId ?? (await defaultTravelTemplateFileId(db));
  if (fileId === null) throw templateMissing();
  return fileId;
}

/** `POST /events/:id/seen` (M7-D12): the caller opened the event; also on a cancelled one. */
export async function markEventSeen(deps: EventsDeps, actor: Actor, id: string): Promise<void> {
  await visibleEvent(deps.db, actor, id);
  await markSeen(deps.db, actor.userId, id, deps.now());
}
