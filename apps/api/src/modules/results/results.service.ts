import {
  can,
  eventDays,
  eventFirstDay,
  medalOf,
  parseMark,
  parseWind,
  resultsOpen,
  resultStatusProblem,
  type Actor,
  type CompetitionResultBody,
  type CompetitionResultUpdate,
  type Measurement,
  type ResultAttempts,
  type ResultRef,
} from '@escolinha/shared';
import type { Db } from '../../db/client.js';
import { forbidden, HttpError, notFound } from '../../http/errors.js';
import { diffChanges, recordAudit } from '../audit/audit.service.js';
import type { DbExecutor, DbTransaction } from '../auth/auth.repository.js';
import { activeCategoryRanges, athleteSummaries } from '../events/events.repository.js';
import { eventCancelled, visibleEvent, type VisibleEvent } from '../events/events.service.js';
import {
  categoryOf,
  eventYear,
  loadParticipation,
  type LoadedParticipation,
} from '../events/participations.service.js';
import type { RequestMeta } from '../trainings/trainings.service.js';
import { isUniqueViolation } from '../users/users.service.js';
import {
  categoryExists,
  deleteResult,
  eventResultRows,
  findResult,
  insertResult,
  lockResult,
  lockResultDiscipline,
  resultViewRow,
  updateResult,
  type ResultRow,
  type ResultViewRow,
} from './results.repository.js';
import type { CompetitionResultView, EventResults } from './results.schemas.js';

// Competition results (M7-D17, D18, D27). A write locks the event `FOR SHARE`, then the
// participation `FOR SHARE`, then (edit and delete) the result `FOR UPDATE`, then the discipline
// `FOR SHARE`: the order of `EventLock` in the events repository. So it never runs beside a cancel,
// a removal or a change of the discipline, and two changes of one result run in turn.

export interface ResultsDeps {
  db: Db;
  now: () => Date;
}

const ENTITY = 'competition_result';

const resultNotFound = () => notFound('result_not_found', 'Resultado não encontrado.');
const resultExists = () =>
  new HttpError(409, 'result_exists', 'Já existe um resultado desta prova nesta fase.');
const staffEntered = () =>
  new HttpError(
    403,
    'result_staff_entered',
    'Este resultado foi lançado pela equipe. Peça a ela para alterar.',
  );
const invalidMark = () => new HttpError(400, 'invalid_mark', 'Marca inválida para esta prova.');
const invalidWind = () =>
  new HttpError(400, 'invalid_wind', 'Vento inválido, ou a prova não mede vento.');
const statusConflict = () =>
  new HttpError(
    400,
    'result_status_conflict',
    'Quem concluiu a prova precisa de marca ou colocação; os demais não têm marca. A regra só vale para desclassificação.',
  );

/** Why results of the event cannot be written now (M7-D8, D17), or `null`. */
function windowProblem(event: VisibleEvent, now: Date): HttpError | null {
  if (event.row.cancelledAt !== null) return eventCancelled();
  if (!resultsOpen(event.row, now)) {
    return new HttpError(409, 'event_not_started', 'O evento ainda não começou.');
  }
  return null;
}

const resultDateOutOfEvent = () =>
  new HttpError(
    400,
    'result_date_out_of_event',
    'A data do resultado precisa estar entre o primeiro e o último dia do evento.',
  );

/** A date sent for a result must be one of the event's Rio Verde days (`null` is the first). */
function assertResultDate(event: VisibleEvent, resultDate: string | null | undefined): void {
  if (resultDate != null && !eventDays(event.row).includes(resultDate)) {
    throw resultDateOutOfEvent();
  }
}

const blankToNull = (text: string | null | undefined) => (text ? text : null);

function markValueOf(mark: string, measurement: Measurement): { text: string; value: string } {
  const parsed = parseMark(mark, measurement);
  if (!parsed.ok) throw invalidMark();
  return { text: parsed.text, value: String(parsed.value) };
}

function windValueOf(wind: string, windMeasured: boolean): string {
  const parsed = parseWind(wind);
  if (!windMeasured || !parsed.ok) throw invalidWind();
  return parsed.value.toFixed(1);
}

async function assertCategory(db: DbExecutor, id: string): Promise<void> {
  if (!(await categoryExists(db, id))) {
    throw new HttpError(400, 'category_not_found', 'Categoria não encontrada.');
  }
}

/** The discipline, locked; a newly chosen one must be active. */
async function chosenDiscipline(tx: DbTransaction, id: string, chosenNow: boolean) {
  const discipline = await lockResultDiscipline(tx, id);
  if (!discipline) throw new HttpError(400, 'discipline_not_found', 'Prova não encontrada.');
  if (chosenNow && !discipline.active) {
    throw new HttpError(409, 'discipline_inactive', 'Esta prova está desativada.');
  }
  return discipline;
}

function toView(row: ResultViewRow, canEdit: boolean): CompetitionResultView {
  return {
    id: row.id,
    participationId: row.participationId,
    athleteId: row.athleteId,
    athleteName: row.athleteName,
    discipline: { id: row.disciplineId, name: row.disciplineName, measurement: row.measurement },
    category: row.categoryId === null ? null : { id: row.categoryId, name: row.categoryName ?? '' },
    phase: row.phase,
    resultDate: row.resultDate ?? eventFirstDay({ startsAt: row.eventStartsAt }),
    heatNumber: row.heatNumber,
    lane: row.lane,
    bib: row.bib,
    position: row.position,
    status: row.status,
    mark: row.markText,
    markValue: row.markValue === null ? null : Number(row.markValue),
    timing: row.timing,
    wind: row.windMps === null ? null : Number(row.windMps),
    dqRule: row.dqRule,
    qualification: row.qualification,
    points: row.points,
    // Written only through `resultAttemptsSchema`; the response schema checks it again.
    attempts: row.attempts as ResultAttempts | null,
    notes: row.notes,
    medal: medalOf(row),
    enteredAs: row.enteredAs,
    canEdit,
  };
}

/** The result just written, as its writer reads it. */
async function writtenView(db: DbExecutor, id: string): Promise<CompetitionResultView> {
  const row = await resultViewRow(db, id);
  if (!row) throw new Error('the competition result is gone');
  return toView(row, true);
}

/** What the audit log records of a result: every value of the sheet, and whose it is. */
function auditSnapshot(
  row: ResultRow,
  { event, participation }: LoadedParticipation,
): Record<string, unknown> {
  return {
    eventId: event.row.id,
    athleteId: participation.athleteId,
    participationId: row.participationId,
    disciplineId: row.disciplineId,
    categoryId: row.categoryId,
    phase: row.phase,
    /** As stored: null while the result follows the event's first day. */
    resultDate: row.resultDate,
    heatNumber: row.heatNumber,
    lane: row.lane,
    bib: row.bib,
    position: row.position,
    status: row.status,
    mark: row.markText,
    markValue: row.markValue === null ? null : Number(row.markValue),
    timing: row.timing,
    wind: row.windMps === null ? null : Number(row.windMps),
    dqRule: row.dqRule,
    qualification: row.qualification,
    points: row.points,
    attempts: row.attempts,
    notes: row.notes,
    enteredAs: row.enteredAs,
  };
}

const KEY_FIELDS = ['eventId', 'athleteId'];

/**
 * `POST /participations/:id/results` (M7-D17, D18): management, admin and any coach on any
 * participation (`enteredAs = staff`), the athlete or a linked guardian on their own (`family`).
 * 404 when the participation is not theirs to see. 409 `event_cancelled`, `event_not_started`,
 * `discipline_inactive`, `result_exists`. Without `categoryId`, the athlete's category in the
 * event's year. Audited `competition_result.create`.
 */
export async function createResult(
  deps: ResultsDeps,
  actor: Actor,
  participationId: string,
  body: CompetitionResultBody,
  meta: RequestMeta,
): Promise<CompetitionResultView> {
  const now = deps.now();
  return deps.db.transaction(async (tx) => {
    const check = (loaded: LoadedParticipation) => {
      if (!can(actor, 'competitionResults.record', loaded.ref)) throw forbidden();
    };
    // Once without locks, so who may not write never holds one, and again under them.
    check(await loadParticipation(tx, actor, participationId));
    const loaded = await loadParticipation(tx, actor, participationId, tx, 'share');
    check(loaded);
    const problem = windowProblem(loaded.event, now);
    if (problem) throw problem;

    assertResultDate(loaded.event, body.resultDate);
    const discipline = await chosenDiscipline(tx, body.disciplineId, true);
    if (resultStatusProblem(body)) throw statusConflict();
    const mark = body.mark ? markValueOf(body.mark, discipline.measurement) : null;
    const windMps = body.wind ? windValueOf(body.wind, discipline.windMeasured) : null;

    let categoryId = body.categoryId;
    if (categoryId === undefined) {
      const [athlete] = await athleteSummaries(tx, [loaded.participation.athleteId]);
      categoryId =
        categoryOf(
          athlete?.birthDate ?? null,
          await activeCategoryRanges(tx),
          eventYear(loaded.event.row),
        )?.id ?? null;
    } else if (categoryId !== null) {
      await assertCategory(tx, categoryId);
    }

    const inserted = await insertResult(tx, {
      participationId,
      disciplineId: body.disciplineId,
      categoryId,
      phase: body.phase,
      resultDate: body.resultDate,
      heatNumber: body.heatNumber,
      lane: body.lane,
      bib: blankToNull(body.bib),
      position: body.position,
      status: body.status,
      markText: mark?.text,
      markValue: mark?.value,
      timing: body.timing,
      windMps,
      dqRule: blankToNull(body.dqRule),
      qualification: body.qualification,
      points: body.points,
      attempts: body.attempts,
      notes: blankToNull(body.notes),
      enteredAs: can(actor, 'eventParticipations.readList', loaded.event.ref) ? 'staff' : 'family',
      createdBy: actor.userId,
    });
    if (!inserted) throw resultExists();
    await recordAudit(tx, {
      actor,
      action: 'competition_result.create',
      entity: ENTITY,
      entityId: inserted.id,
      after: auditSnapshot(inserted, loaded),
      ip: meta.ip,
    });
    return writtenView(tx, inserted.id);
  });
}

/**
 * A result the actor may change or delete, locked: 404 when its participation is not theirs to
 * see, 403 `result_staff_entered` for a family on a staff row, then the event's 409s.
 */
async function writableResult(
  tx: DbTransaction,
  actor: Actor,
  id: string,
  action: 'competitionResults.update' | 'competitionResults.delete',
  now: Date,
): Promise<{ row: ResultRow; loaded: LoadedParticipation }> {
  const found = await findResult(tx, id);
  if (!found) throw resultNotFound();
  const load = (lock?: DbTransaction) =>
    loadParticipation(tx, actor, found.participationId, lock, 'share').catch((error: unknown) => {
      if (error instanceof HttpError && error.statusCode === 404) throw resultNotFound();
      throw error;
    });
  const check = (loaded: LoadedParticipation, row: ResultRow) => {
    const ref: ResultRef = { ...loaded.ref, enteredAs: row.enteredAs };
    if (!can(actor, action, ref)) throw staffEntered();
  };
  check(await load(), found);
  const loaded = await load(tx);
  const row = await lockResult(tx, id);
  if (!row) throw resultNotFound();
  check(loaded, row);
  const problem = windowProblem(loaded.event, now);
  if (problem) throw problem;
  return { row, loaded };
}

/** The columns an edit leaves, from the row as it is and what was sent (`null` clears). */
async function editedValues(
  tx: DbTransaction,
  event: VisibleEvent,
  row: ResultRow,
  body: CompetitionResultUpdate,
): Promise<Partial<ResultRow>> {
  const sent = <T>(value: T | undefined, current: T) => (value === undefined ? current : value);
  assertResultDate(event, body.resultDate);
  const disciplineId = body.disciplineId ?? row.disciplineId;
  const moved = disciplineId !== row.disciplineId;
  const discipline = await chosenDiscipline(tx, disciplineId, moved);

  const next = {
    disciplineId,
    categoryId: sent(body.categoryId, row.categoryId),
    phase: body.phase ?? row.phase,
    resultDate: sent(body.resultDate, row.resultDate),
    heatNumber: sent(body.heatNumber, row.heatNumber),
    lane: sent(body.lane, row.lane),
    bib: body.bib === undefined ? row.bib : blankToNull(body.bib),
    position: sent(body.position, row.position),
    status: body.status ?? row.status,
    markText: sent(body.mark, row.markText),
    markValue: row.markValue,
    timing: sent(body.timing, row.timing),
    windMps: row.windMps,
    dqRule: body.dqRule === undefined ? row.dqRule : blankToNull(body.dqRule),
    qualification: sent(body.qualification, row.qualification),
    points: sent(body.points, row.points),
    attempts: sent<unknown>(body.attempts, row.attempts),
    notes: body.notes === undefined ? row.notes : blankToNull(body.notes),
  };
  if (resultStatusProblem({ ...next, mark: next.markText })) throw statusConflict();
  if (body.categoryId) await assertCategory(tx, body.categoryId);

  if (next.markText === null) {
    next.markValue = null;
  } else if (body.mark !== undefined || moved) {
    // Moved to another discipline, the stored text is read again with its measurement.
    const mark = markValueOf(next.markText, discipline.measurement);
    next.markText = mark.text;
    next.markValue = mark.value;
  }
  if (body.wind !== undefined) {
    next.windMps = body.wind === null ? null : windValueOf(body.wind, discipline.windMeasured);
  } else if (moved && row.windMps !== null && !discipline.windMeasured) {
    throw invalidWind();
  }
  return next;
}

/**
 * `PATCH /competition-results/:id` (M7-D18): the rules of the creation on the merged row. The
 * author (`enteredAs`) never changes. An edit that changes nothing writes and audits nothing.
 * Audited `competition_result.update` with before and after.
 */
export async function editResult(
  deps: ResultsDeps,
  actor: Actor,
  id: string,
  body: CompetitionResultUpdate,
  meta: RequestMeta,
): Promise<CompetitionResultView> {
  const now = deps.now();
  try {
    return await deps.db.transaction(async (tx) => {
      const { row, loaded } = await writableResult(tx, actor, id, 'competitionResults.update', now);
      const values = await editedValues(tx, loaded.event, row, body);
      const before = auditSnapshot(row, loaded);
      const after = auditSnapshot({ ...row, ...values }, loaded);
      if (Object.keys(diffChanges(before, after)).length > 0) {
        await updateResult(tx, id, { ...values, updatedBy: actor.userId });
        await recordAudit(tx, {
          actor,
          action: 'competition_result.update',
          entity: ENTITY,
          entityId: id,
          before,
          after,
          keyFields: KEY_FIELDS,
          ip: meta.ip,
        });
      }
      return writtenView(tx, id);
    });
  } catch (error) {
    // The new discipline or phase is already taken by another row of the participation.
    if (isUniqueViolation(error)) throw resultExists();
    throw error;
  }
}

/** `DELETE /competition-results/:id` (M7-D18). Audited `competition_result.delete`. */
export async function removeResult(
  deps: ResultsDeps,
  actor: Actor,
  id: string,
  meta: RequestMeta,
): Promise<void> {
  const now = deps.now();
  await deps.db.transaction(async (tx) => {
    const { row, loaded } = await writableResult(tx, actor, id, 'competitionResults.delete', now);
    await deleteResult(tx, id);
    await recordAudit(tx, {
      actor,
      action: 'competition_result.delete',
      entity: ENTITY,
      entityId: id,
      before: auditSnapshot(row, loaded),
      ip: meta.ip,
    });
  });
}

/**
 * `GET /events/:id/results` (M7-D27, D28): management, admin and any coach get every row, a family
 * only its own athletes'. 404 for a hidden event, 403 for a family with no athlete in an open one.
 * Reads keep working on a cancelled event.
 */
export async function listEventResults(
  deps: ResultsDeps,
  actor: Actor,
  eventId: string,
): Promise<EventResults> {
  const event = await visibleEvent(deps.db, actor, eventId);
  if (!can(actor, 'competitionResults.readEvent', event.ref)) throw forbidden();
  const everyone = can(actor, 'eventParticipations.readList', event.ref);
  const rows = await eventResultRows(
    deps.db,
    eventId,
    everyone ? undefined : event.own.map((participation) => participation.athleteId),
  );
  const open = windowProblem(event, deps.now()) === null;
  return {
    results: rows.map((row) =>
      toView(
        row,
        open &&
          can(actor, 'competitionResults.update', {
            athleteId: row.athleteId,
            eventId,
            access: event.row.access,
            participationId: row.participationId,
            enteredAs: row.enteredAs,
          }),
      ),
    ),
  };
}
