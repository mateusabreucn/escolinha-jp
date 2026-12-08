import {
  can,
  categoryFor,
  evaluateChecklist,
  evaluateTravelAuthorization,
  eventFirstDay,
  joinProblem,
  localDay,
  participationWarnings,
  rsvpAnswersAs,
  rsvpProblem,
  type Actor,
  type ConvocationBody,
  type DisciplineKind,
  type ParticipationRef,
  type ParticipationWarning,
  type RsvpBody,
} from '@escolinha/shared';
import { forbidden, HttpError, notFound } from '../../http/errors.js';
import { recordAudit } from '../audit/audit.service.js';
import type { DbExecutor, DbTransaction } from '../auth/auth.repository.js';
import type { RequestMeta } from '../trainings/trainings.service.js';
import {
  activeCategoryRanges,
  athleteSummaries,
  competitionDocumentTypes,
  deleteParticipation,
  disciplinesOfParticipations,
  existingGroupIds,
  findParticipation,
  findParticipationOf,
  groupMembersOn,
  insertParticipations,
  latestAuthorizationStatuses,
  latestDocuments,
  lockDisciplines,
  lockParticipation,
  participantRows,
  participationHasRecords,
  replaceParticipationDisciplines,
  updateRsvp,
  type CategoryRangeRow,
  type ParticipationLock,
  type ParticipationRow,
} from './events.repository.js';
import type {
  ConvocationResult,
  EventParticipation,
  ParticipantList,
  ParticipantListRow,
} from './events.schemas.js';
import {
  eventCancelled,
  eventNotFound,
  visibleEvent,
  type EventsDeps,
  type VisibleEvent,
} from './events.service.js';

// Participations of an event (M7-D5, D6, D7, D9). Every write locks the event row `FOR SHARE`
// before it reads `access` and `cancelledAt`, then the participation (`FOR UPDATE` for writes on
// it, `FOR SHARE` for a travel authorization that hangs on it, `ParticipationLock`), then the
// disciplines `FOR SHARE`: the order of `EventLock` in the repository. The checks run once without
// any lock first, so a caller who may not write never holds one, and again under the locks.

export const participationNotFound = () =>
  notFound('participation_not_found', 'Participação não encontrada.');

const PARTICIPATION_ENTITY = 'event_participation';
const EVENT_ENTITY = 'event';

const participationView = (row: ParticipationRow): EventParticipation => ({
  id: row.id,
  eventId: row.eventId,
  athleteId: row.athleteId,
  origin: row.origin,
  rsvp: row.rsvp,
  rsvpAt: row.rsvpAt?.toISOString() ?? null,
});

export interface LoadedParticipation {
  event: VisibleEvent;
  participation: ParticipationRow;
  ref: ParticipationRef;
}

/**
 * The participation and its event as the caller may see them: 404 when either does not exist,
 * the athlete's person was deleted, the event is hidden from the caller, or the participation is
 * not theirs to see (families see only their own athletes' participations, M7-D4). With a
 * transaction, the event row is locked `FOR SHARE` and then the participation as `lock` says.
 */
export async function loadParticipation(
  db: DbExecutor,
  actor: Actor,
  id: string,
  tx?: DbTransaction,
  lock: ParticipationLock = 'update',
): Promise<LoadedParticipation> {
  const found = await findParticipation(db, id);
  if (!found) throw participationNotFound();
  // A hidden event answers like an unknown participation: nothing tells that one exists.
  const event = await visibleEvent(db, actor, found.eventId, tx, 'share').catch(
    (error: unknown) => {
      if (error instanceof HttpError && error.statusCode === 404) throw participationNotFound();
      throw error;
    },
  );
  const participation = tx ? await lockParticipation(tx, id, lock) : found;
  if (!participation) throw participationNotFound();
  const ref: ParticipationRef = {
    athleteId: participation.athleteId,
    eventId: participation.eventId,
    access: event.row.access,
    participationId: participation.id,
  };
  const seesParticipants = can(actor, 'eventParticipations.readList', event.ref);
  const ownAthlete = event.own.some((own) => own.id === participation.id);
  if (!seesParticipants && !ownAthlete) throw participationNotFound();
  return { event, participation, ref };
}

/** A staff action (`remove`, `setDisciplines`) on a participation: 403 for its own family. */
async function staffParticipation(
  tx: DbTransaction,
  actor: Actor,
  id: string,
  action: 'eventParticipations.remove' | 'eventParticipations.setDisciplines',
): Promise<LoadedParticipation> {
  const unlocked = await loadParticipation(tx, actor, id);
  if (!can(actor, action, unlocked.ref)) throw forbidden();
  const loaded = await loadParticipation(tx, actor, id, tx);
  if (!can(actor, action, loaded.ref)) throw forbidden();
  return loaded;
}

/** The event for convoking: 404 when hidden, 403 when seen but not staff, locked `FOR SHARE`. */
async function convokableEvent(tx: DbTransaction, actor: Actor, id: string) {
  const unlocked = await visibleEvent(tx, actor, id);
  if (!can(actor, 'eventParticipations.convoke', unlocked.ref)) throw forbidden();
  const event = await visibleEvent(tx, actor, id, tx, 'share');
  if (!can(actor, 'eventParticipations.convoke', event.ref)) throw forbidden();
  return event;
}

/**
 * `POST /events/:id/convocations` (M7-D6): management, admin and any coach, on open and
 * exclusive events, past ones included, never on a cancelled one (409 `event_cancelled`). A group
 * gives its members open today in Rio Verde (a snapshot); `inactive` athletes and athletes already
 * in the event are skipped with the reason. 400 `athlete_not_found` / `group_not_found` for an
 * unknown id, nothing added. Audited `event.convoke` with the counts and the athletes added.
 */
export async function convoke(
  deps: EventsDeps,
  actor: Actor,
  eventId: string,
  body: ConvocationBody,
  meta: RequestMeta,
): Promise<ConvocationResult> {
  const now = deps.now();
  return deps.db.transaction(async (tx) => {
    const { row } = await convokableEvent(tx, actor, eventId);
    if (row.cancelledAt !== null) throw eventCancelled();

    const groups = await existingGroupIds(tx, body.groupIds);
    if (body.groupIds.some((id) => !groups.has(id))) {
      throw new HttpError(400, 'group_not_found', 'Grupo não encontrado.');
    }
    const members = await groupMembersOn(tx, body.groupIds, localDay(now));
    const ids = [...new Set([...members, ...body.athleteIds])];
    const summaries = new Map((await athleteSummaries(tx, ids)).map((a) => [a.id, a]));
    if (body.athleteIds.some((id) => !summaries.has(id))) {
      throw new HttpError(400, 'athlete_not_found', 'Atleta não encontrado.');
    }

    const nameOf = (athleteId: string) => summaries.get(athleteId)?.name ?? '';
    const inactive = ids.filter((id) => summaries.get(id)?.status === 'inactive');
    const candidates = ids.filter((id) => summaries.get(id)?.status !== 'inactive');
    const inserted = await insertParticipations(
      tx,
      candidates.map((athleteId) => ({
        eventId,
        athleteId,
        origin: 'convoked' as const,
        addedBy: actor.userId,
      })),
    );
    const insertedIds = new Set(inserted.map((p) => p.athleteId));

    const result: ConvocationResult = {
      added: inserted
        .map((p) => ({ athleteId: p.athleteId, participationId: p.id, name: nameOf(p.athleteId) }))
        .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')),
      skipped: [
        ...inactive.map((athleteId) => ({
          athleteId,
          name: nameOf(athleteId),
          reason: 'athlete_inactive' as const,
        })),
        ...candidates
          .filter((athleteId) => !insertedIds.has(athleteId))
          .map((athleteId) => ({
            athleteId,
            name: nameOf(athleteId),
            reason: 'already_participating' as const,
          })),
      ].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')),
    };
    await recordAudit(tx, {
      actor,
      action: 'event.convoke',
      entity: EVENT_ENTITY,
      entityId: eventId,
      after: {
        groupIds: [...body.groupIds],
        addedCount: result.added.length,
        skippedCount: result.skipped.length,
        athleteIds: inserted.map((p) => p.athleteId),
      },
      ip: meta.ip,
    });
    return result;
  });
}

/**
 * `POST /events/:id/join` (M7-D5): the athlete or a linked guardian, on an open event (404 on an
 * exclusive one, even when they see it). 201 with a joined participation answered `yes`; 200 with
 * the existing one when the athlete already takes part. 409 `event_cancelled`, `event_started`,
 * `athlete_inactive`. An athlete the caller does not act for: 403 for staff, who see every
 * athlete, 404 for anyone else. Not audited.
 */
export async function joinEvent(
  deps: EventsDeps,
  actor: Actor,
  eventId: string,
  athleteId: string,
): Promise<{ created: boolean; participation: EventParticipation }> {
  const now = deps.now();
  return deps.db.transaction(async (tx) => {
    const check = (event: VisibleEvent) => {
      if (event.row.access !== 'open') throw eventNotFound();
      const target = { athleteId, eventId, access: event.row.access };
      if (!can(actor, 'eventParticipations.join', target)) {
        if (can(actor, 'eventParticipations.readList', event.ref)) throw forbidden();
        throw notFound('athlete_not_found', 'Atleta não encontrado.');
      }
    };
    check(await visibleEvent(tx, actor, eventId));
    const event = await visibleEvent(tx, actor, eventId, tx, 'share');
    check(event);
    if (event.row.cancelledAt !== null) throw eventCancelled();

    // Before the existing participation: a deleted person is never answered for (M6-D25).
    const [athlete] = await athleteSummaries(tx, [athleteId]);
    if (!athlete) throw notFound('athlete_not_found', 'Atleta não encontrado.');
    const existing = await findParticipationOf(tx, eventId, athleteId);
    if (existing) return { created: false, participation: participationView(existing) };
    const problem = joinProblem(event.row, athlete.status, now);
    if (problem === 'event_started') {
      throw new HttpError(409, 'event_started', 'O evento já começou.');
    }
    if (problem === 'athlete_inactive') {
      throw new HttpError(409, 'athlete_inactive', 'O atleta está inativo.');
    }

    const [inserted] = await insertParticipations(tx, [
      {
        eventId,
        athleteId,
        origin: 'joined',
        rsvp: 'yes',
        rsvpBy: actor.userId,
        rsvpAt: now,
        addedBy: actor.userId,
      },
    ]);
    if (inserted) return { created: true, participation: participationView(inserted) };
    // Joined at the same moment by another request (the other guardian): that one stands.
    const raced = await findParticipationOf(tx, eventId, athleteId);
    if (!raced) throw new Error('event_participations insert skipped without a row');
    return { created: false, participation: participationView(raced) };
  });
}

/**
 * `PUT /participations/:id/rsvp` (M7-D7): the athlete or a linked guardian until the start (409
 * `event_started` afterwards), staff and any coach at any time, audited `event.rsvp_on_behalf`. A
 * staff member who is also the athlete or a guardian answers as staff. 409 `event_cancelled` for
 * everyone. The last writer is kept in `rsvpBy`, `rsvpAt`.
 */
export async function answerRsvp(
  deps: EventsDeps,
  actor: Actor,
  id: string,
  body: RsvpBody,
  meta: RequestMeta,
): Promise<EventParticipation> {
  const now = deps.now();
  return deps.db.transaction(async (tx) => {
    const answersAsOn = (loaded: LoadedParticipation) => {
      const answersAs = rsvpAnswersAs(actor, loaded.ref);
      if (answersAs === null) throw participationNotFound();
      return answersAs;
    };
    answersAsOn(await loadParticipation(tx, actor, id));
    const loaded = await loadParticipation(tx, actor, id, tx);
    const answersAs = answersAsOn(loaded);
    const problem = rsvpProblem(loaded.event.row, answersAs, now);
    if (problem === 'event_cancelled') throw eventCancelled();
    if (problem === 'event_started') {
      throw new HttpError(
        409,
        'event_started',
        'O evento já começou. Peça à equipe para registrar a resposta.',
      );
    }

    const before = loaded.participation;
    const after = await updateRsvp(tx, id, { rsvp: body.rsvp, rsvpBy: actor.userId, rsvpAt: now });
    if (answersAs === 'staff') {
      await recordAudit(tx, {
        actor,
        action: 'event.rsvp_on_behalf',
        entity: PARTICIPATION_ENTITY,
        entityId: id,
        before: { eventId: before.eventId, athleteId: before.athleteId, rsvp: before.rsvp },
        after: { eventId: after.eventId, athleteId: after.athleteId, rsvp: after.rsvp },
        keyFields: ['eventId', 'athleteId'],
        ip: meta.ip,
      });
    }
    return participationView(after);
  });
}

/** The event's year decides the category, like a CBAt entry (age = year − birth year). */
export const eventYear = (row: { startsAt: Date }) => Number(eventFirstDay(row).slice(0, 4));

export function categoryOf(
  birthDate: string | null,
  categories: readonly CategoryRangeRow[],
  year: number,
): CategoryRangeRow | null {
  return birthDate === null ? null : categoryFor(birthDate, categories, year);
}

function warningsOf(
  category: CategoryRangeRow | null,
  kinds: readonly DisciplineKind[],
): ParticipationWarning[] {
  return participationWarnings(category?.code ?? null, kinds);
}

/**
 * `PUT /participations/:id/disciplines` (M7-D9): management, admin and any coach replace the
 * disciplines. A discipline not set yet must be active (409 `discipline_inactive`); one already
 * set stays even after it was deactivated. 400 `discipline_not_found`. Warnings never block.
 * 409 `event_cancelled`. Not audited (M7-D6 lists the audited participation actions).
 */
export async function setParticipationDisciplines(
  deps: EventsDeps,
  actor: Actor,
  id: string,
  disciplineIds: readonly string[],
): Promise<{ disciplineIds: string[]; warnings: ParticipationWarning[] }> {
  return deps.db.transaction(async (tx) => {
    const { event, participation } = await staffParticipation(
      tx,
      actor,
      id,
      'eventParticipations.setDisciplines',
    );
    if (event.row.cancelledAt !== null) throw eventCancelled();

    const found = await lockDisciplines(tx, disciplineIds);
    if (found.length !== disciplineIds.length) {
      throw new HttpError(400, 'discipline_not_found', 'Prova não encontrada.');
    }
    const current = new Set(
      (await disciplinesOfParticipations(tx, [id])).map((discipline) => discipline.id),
    );
    if (found.some((discipline) => !discipline.active && !current.has(discipline.id))) {
      throw new HttpError(409, 'discipline_inactive', 'Esta prova está desativada.');
    }
    await replaceParticipationDisciplines(tx, id, disciplineIds);

    const [athlete] = await athleteSummaries(tx, [participation.athleteId]);
    const category = categoryOf(
      athlete?.birthDate ?? null,
      await activeCategoryRanges(tx),
      eventYear(event.row),
    );
    return {
      disciplineIds: found.map((discipline) => discipline.id),
      warnings: warningsOf(
        category,
        found.map((discipline) => discipline.kind),
      ),
    };
  });
}

/**
 * `DELETE /events/:id/participations/:participationId` (M7-D6): management, admin and any coach,
 * while the participation has no result, no travel authorization and no roll call record that was
 * not removed (409 `participation_has_records`). 409 `event_cancelled`. Audited
 * `event.participation_remove` on the event.
 */
export async function removeParticipation(
  deps: EventsDeps,
  actor: Actor,
  eventId: string,
  id: string,
  meta: RequestMeta,
): Promise<void> {
  await deps.db.transaction(async (tx) => {
    const found = await findParticipation(tx, id);
    if (!found || found.eventId !== eventId) throw participationNotFound();
    const { event, participation } = await staffParticipation(
      tx,
      actor,
      id,
      'eventParticipations.remove',
    );
    if (event.row.cancelledAt !== null) throw eventCancelled();
    if (await participationHasRecords(tx, participation)) {
      throw new HttpError(
        409,
        'participation_has_records',
        'Este atleta já tem resultado, autorização de viagem ou chamada no evento. Retire-o da chamada antes de remover.',
      );
    }
    await deleteParticipation(tx, id);
    await recordAudit(tx, {
      actor,
      action: 'event.participation_remove',
      entity: EVENT_ENTITY,
      entityId: eventId,
      before: {
        participationId: participation.id,
        athleteId: participation.athleteId,
        origin: participation.origin,
        rsvp: participation.rsvp,
      },
      ip: meta.ip,
    });
  });
}

/**
 * `GET /events/:id/participations`: management and admin get the checklist view, any coach the
 * list view (no checklist field). A family gets 403 on an event it sees, 404 otherwise. Athletes
 * whose person was deleted are left out (M6-D25).
 *
 * The checklist (M7-D10): the travel authorization on every event (M7-D11), and on a competition
 * the documents it asks of each athlete judged on the start date, the CBAt warnings and "Pronto".
 */
export async function listParticipants(
  deps: EventsDeps,
  actor: Actor,
  eventId: string,
): Promise<ParticipantList> {
  const { row, ref } = await visibleEvent(deps.db, actor, eventId);
  if (!can(actor, 'eventParticipations.readList', ref)) throw forbidden();

  const rows = await participantRows(deps.db, eventId);
  const ids = rows.map((participant) => participant.participationId);
  const [disciplines, categories] = await Promise.all([
    disciplinesOfParticipations(deps.db, ids),
    activeCategoryRanges(deps.db),
  ]);
  const year = eventYear(row);
  const listRows: ParticipantListRow[] = rows.map((participant) => {
    const own = disciplines.filter((d) => d.participationId === participant.participationId);
    const category = categoryOf(participant.birthDate, categories, year);
    return {
      participationId: participant.participationId,
      athleteId: participant.athleteId,
      name: participant.name,
      category: category ? { id: category.id, name: category.name } : null,
      athleteStatus: participant.athleteStatus,
      sex: participant.sex,
      origin: participant.origin,
      rsvp: participant.rsvp,
      rsvpAt: participant.rsvpAt?.toISOString() ?? null,
      disciplines: own.map((d) => ({ id: d.id, name: d.name })),
      warnings: warningsOf(
        category,
        own.map((d) => d.kind),
      ),
    };
  });
  if (!can(actor, 'eventParticipations.readChecklist', ref)) {
    return { view: 'list', participants: listRows };
  }

  const now = deps.now();
  const competition = row.type === 'external_competition';
  const [latest, types] = await Promise.all([
    latestAuthorizationStatuses(deps.db, ids),
    competition ? competitionDocumentTypes(deps.db) : Promise.resolve([]),
  ]);
  const documents = await latestDocuments(
    deps.db,
    rows.map((participant) => participant.athleteId),
    types.map((type) => type.id),
  );
  const documentsOf = (athleteId: string) =>
    new Map(
      documents
        .filter((document) => document.athleteId === athleteId)
        .map((document) => [document.documentTypeId, document]),
    );

  return {
    view: 'checklist',
    participants: listRows.map((listRow, index) => {
      const participant = rows[index]!;
      const authorizationStatus = latest.get(participant.participationId) ?? null;
      const checklist = evaluateChecklist(
        {
          event: row,
          athlete: participant,
          rsvp: participant.rsvp,
          documentTypes: types,
          documents: documentsOf(participant.athleteId),
          authorizationStatus,
        },
        now,
      );
      return {
        ...listRow,
        travelAuthorization: evaluateTravelAuthorization(
          row,
          participant.birthDate,
          participant.rsvp,
          authorizationStatus,
          now,
        ),
        checklist: checklist && {
          documents: checklist.documents.map(({ type, status }) => ({
            documentTypeId: type.id,
            name: type.name,
            status,
          })),
          cbatWarnings: checklist.cbatWarnings,
          ready: checklist.ready,
        },
      };
    }),
  };
}
