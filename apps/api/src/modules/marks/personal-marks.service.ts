import {
  can,
  localDay,
  parseMark,
  parseWind,
  personalMarkProblem,
  type Actor,
  type BrazilianState,
  type PersonalMarkBody,
  type PersonalMarkUpdate,
} from '@escolinha/shared';
import type { Db } from '../../db/client.js';
import { HttpError, forbidden, notFound } from '../../http/errors.js';
import { diffChanges, recordAudit } from '../audit/audit.service.js';
import type { DbTransaction } from '../auth/auth.repository.js';
import type { RequestMeta } from '../trainings/trainings.service.js';
import {
  deletePersonalMark,
  findPersonalMark,
  insertPersonalMark,
  lockMarkDiscipline,
  lockPersonalMark,
  updatePersonalMark,
  visibleAthleteId,
  type MarkDiscipline,
  type NewPersonalMarkRow,
  type PersonalMarkRow,
} from './marks.repository.js';
import type { PersonalMarkView } from './marks.schemas.js';

// Manual personal marks (M7-D19). Who: management, admin and coaches of the athlete on any mark
// (`enteredAs = staff` when they create it); the athlete and linked guardians on their own
// (`family`). Anyone else gets 404, as the athlete's marks are not theirs to see (M7 §4.1).
// A write locks the mark `FOR UPDATE` (edit, delete), then the discipline `FOR SHARE`, and only
// then reads the mark, so a change of the discipline's measurement is never read halfway.

export interface MarksDeps {
  db: Db;
  now: () => Date;
}

const ENTITY = 'personal_mark';
const KEY_FIELDS = ['athleteId'];

const athleteNotFound = () => notFound('athlete_not_found', 'Atleta não encontrado.');
const markNotFound = () => notFound('personal_mark_not_found', 'Marca não encontrada.');
const staffEntered = () =>
  forbidden('mark_staff_entered', 'Esta marca foi lançada pela equipe. Peça a ela para alterar.');
const invalidMark = () => new HttpError(400, 'invalid_mark', 'Marca inválida para esta prova.');
const invalidWind = () =>
  new HttpError(400, 'invalid_wind', 'Vento inválido, ou a prova não mede vento.');
const disciplineNotFound = () =>
  new HttpError(400, 'discipline_not_found', 'Prova não encontrada.');
const disciplineInactive = () =>
  new HttpError(409, 'discipline_inactive', 'Esta prova está desativada.');
const PROBLEMS = {
  date_in_future: () =>
    new HttpError(400, 'date_in_future', 'A data da marca não pode ser depois de hoje.'),
  competition_name_required: () =>
    new HttpError(400, 'competition_name_required', 'Informe o nome da competição.'),
};

const blankToNull = (text: string | null | undefined) => (text ? text : null);

/** The discipline, locked; a newly chosen one must be active. */
async function chosenDiscipline(
  tx: DbTransaction,
  id: string,
  chosenNow: boolean,
): Promise<MarkDiscipline> {
  const discipline = await lockMarkDiscipline(tx, id);
  if (!discipline) throw disciplineNotFound();
  if (chosenNow && !discipline.active) throw disciplineInactive();
  return discipline;
}

function markValues(text: string, discipline: MarkDiscipline) {
  const parsed = parseMark(text, discipline.measurement);
  if (!parsed.ok) throw invalidMark();
  return { markText: parsed.text, markValue: String(parsed.value) };
}

function windValue(text: string, discipline: MarkDiscipline): string {
  const parsed = parseWind(text);
  if (!discipline.windMeasured || !parsed.ok) throw invalidWind();
  return parsed.value.toFixed(1);
}

/** The rules with their own codes, on the row as it will be stored. */
function assertRules(
  row: Pick<PersonalMarkRow, 'context' | 'date' | 'competitionName'>,
  now: Date,
) {
  const problem = personalMarkProblem(row, localDay(now));
  if (problem) throw PROBLEMS[problem]();
}

/** Only a competition mark carries competition data; a training mark has none. */
function withoutCompetitionData<T extends Partial<PersonalMarkRow>>(row: T): T {
  if (row.context !== 'training') return row;
  return { ...row, competitionName: null, level: null, city: null, state: null, position: null };
}

function toView(row: PersonalMarkRow, discipline: MarkDiscipline): PersonalMarkView {
  return {
    id: row.id,
    athleteId: row.athleteId,
    discipline: { id: discipline.id, name: discipline.name, measurement: discipline.measurement },
    date: row.date,
    context: row.context,
    mark: row.markText,
    markValue: Number(row.markValue),
    timing: row.timing,
    wind: row.windMps === null ? null : Number(row.windMps),
    competitionName: row.competitionName,
    level: row.level,
    city: row.city,
    // Written only through the body schema's list of states.
    state: row.state as BrazilianState | null,
    position: row.position,
    notes: row.notes,
    enteredAs: row.enteredAs,
    canEdit: true,
  };
}

/** What the audit log records of a mark: every value, and whose it is. */
function auditSnapshot(row: PersonalMarkRow): Record<string, unknown> {
  return {
    athleteId: row.athleteId,
    disciplineId: row.disciplineId,
    date: row.date,
    context: row.context,
    mark: row.markText,
    markValue: Number(row.markValue),
    timing: row.timing,
    wind: row.windMps === null ? null : Number(row.windMps),
    competitionName: row.competitionName,
    level: row.level,
    city: row.city,
    state: row.state,
    position: row.position,
    notes: row.notes,
    enteredAs: row.enteredAs,
  };
}

/**
 * `POST /athletes/:id/personal-marks` (M7-D19). 404 for an athlete the actor may not add marks
 * to; 400 `invalid_mark`, `invalid_wind`, `date_in_future` (Rio Verde's today),
 * `competition_name_required`, `discipline_not_found`; 409 `discipline_inactive`. Audited
 * `personal_mark.create`.
 */
export async function createPersonalMark(
  deps: MarksDeps,
  actor: Actor,
  athleteId: string,
  body: PersonalMarkBody,
  meta: RequestMeta,
): Promise<PersonalMarkView> {
  const now = deps.now();
  return deps.db.transaction(async (tx) => {
    const found = await visibleAthleteId(tx, athleteId);
    if (!found || !can(actor, 'personalMarks.create', { athleteId: found })) {
      throw athleteNotFound();
    }
    const discipline = await chosenDiscipline(tx, body.disciplineId, true);
    const values: NewPersonalMarkRow = withoutCompetitionData({
      athleteId: found,
      disciplineId: discipline.id,
      date: body.date,
      context: body.context,
      ...markValues(body.mark, discipline),
      timing: body.timing ?? null,
      windMps: body.wind ? windValue(body.wind, discipline) : null,
      competitionName: blankToNull(body.competitionName),
      level: body.level ?? null,
      city: blankToNull(body.city),
      state: body.state ?? null,
      position: body.position ?? null,
      notes: blankToNull(body.notes),
      // Staff and coaches of the athlete are the reviewers of its marks; everyone else is family.
      enteredAs: can(actor, 'trainingMarks.review', { athleteId: found }) ? 'staff' : 'family',
      createdBy: actor.userId,
    });
    assertRules({ ...values, competitionName: values.competitionName ?? null }, now);
    const row = await insertPersonalMark(tx, values);
    await recordAudit(tx, {
      actor,
      action: 'personal_mark.create',
      entity: ENTITY,
      entityId: row.id,
      after: auditSnapshot(row),
      ip: meta.ip,
    });
    return toView(row, discipline);
  });
}

type WriteAction = 'personalMarks.update' | 'personalMarks.delete';

/**
 * The mark, locked, when the actor may change it: 404 when the athlete is not theirs to see (or
 * deleted), 403 `mark_staff_entered` for a family on a staff mark. Checked once without the lock,
 * so who may not write never holds it, and again under it.
 */
async function writableMark(
  tx: DbTransaction,
  actor: Actor,
  id: string,
  action: WriteAction,
): Promise<PersonalMarkRow> {
  const check = async (row: PersonalMarkRow | undefined) => {
    if (!row || !(await visibleAthleteId(tx, row.athleteId))) throw markNotFound();
    if (can(actor, action, { athleteId: row.athleteId, enteredAs: row.enteredAs })) return row;
    if (can(actor, 'personalMarks.create', { athleteId: row.athleteId })) throw staffEntered();
    throw markNotFound();
  };
  await check(await findPersonalMark(tx, id));
  return check(await lockPersonalMark(tx, id));
}

/**
 * `PATCH /personal-marks/:id` (M7-D19): only what is sent; `null` clears. The rules of the
 * creation apply to the merged mark; moving it to `training` clears its competition data. The
 * author never changes. An edit that changes nothing writes and audits nothing. Audited
 * `personal_mark.update` with before and after.
 */
export async function editPersonalMark(
  deps: MarksDeps,
  actor: Actor,
  id: string,
  body: PersonalMarkUpdate,
  meta: RequestMeta,
): Promise<PersonalMarkView> {
  const now = deps.now();
  return deps.db.transaction(async (tx) => {
    const row = await writableMark(tx, actor, id, 'personalMarks.update');
    const disciplineId = body.disciplineId ?? row.disciplineId;
    const moved = disciplineId !== row.disciplineId;
    const discipline = await chosenDiscipline(tx, disciplineId, moved);

    const sent = <T>(value: T | undefined, current: T) => (value === undefined ? current : value);
    const text = (value: string | null | undefined, current: string | null) =>
      value === undefined ? current : blankToNull(value);
    const next = withoutCompetitionData({
      ...row,
      disciplineId,
      date: body.date ?? row.date,
      context: body.context ?? row.context,
      // Moved to another discipline, the stored text is read again with its measurement.
      ...(body.mark !== undefined || moved
        ? markValues(body.mark ?? row.markText, discipline)
        : {}),
      timing: sent(body.timing, row.timing),
      windMps:
        body.wind === undefined
          ? row.windMps
          : body.wind === null
            ? null
            : windValue(body.wind, discipline),
      competitionName: text(body.competitionName, row.competitionName),
      level: sent(body.level, row.level),
      city: text(body.city, row.city),
      state: sent(body.state, row.state),
      position: sent(body.position, row.position),
      notes: text(body.notes, row.notes),
    });
    if (moved && body.wind === undefined && next.windMps !== null && !discipline.windMeasured) {
      throw invalidWind();
    }
    assertRules(next, now);

    const before = auditSnapshot(row);
    const after = auditSnapshot(next);
    if (Object.keys(diffChanges(before, after)).length === 0) return toView(row, discipline);
    const updated = await updatePersonalMark(tx, id, {
      disciplineId: next.disciplineId,
      date: next.date,
      context: next.context,
      markText: next.markText,
      markValue: next.markValue,
      timing: next.timing,
      windMps: next.windMps,
      competitionName: next.competitionName,
      level: next.level,
      city: next.city,
      state: next.state,
      position: next.position,
      notes: next.notes,
      updatedBy: actor.userId,
    });
    await recordAudit(tx, {
      actor,
      action: 'personal_mark.update',
      entity: ENTITY,
      entityId: id,
      before,
      after,
      keyFields: KEY_FIELDS,
      ip: meta.ip,
    });
    return toView(updated, discipline);
  });
}

/** `DELETE /personal-marks/:id` (M7-D19). Audited `personal_mark.delete` with what it removed. */
export async function removePersonalMark(
  deps: MarksDeps,
  actor: Actor,
  id: string,
  meta: RequestMeta,
): Promise<void> {
  await deps.db.transaction(async (tx) => {
    const row = await writableMark(tx, actor, id, 'personalMarks.delete');
    await deletePersonalMark(tx, id);
    await recordAudit(tx, {
      actor,
      action: 'personal_mark.delete',
      entity: ENTITY,
      entityId: id,
      before: auditSnapshot(row),
      ip: meta.ip,
    });
  });
}
