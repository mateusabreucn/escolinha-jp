import {
  can,
  currentIsoWeek,
  isoWeekRange,
  type Actor,
  type AssignmentRef,
  type AssignmentTargetRef,
} from '@escolinha/shared';
import type { z } from 'zod';
import type { Db } from '../../db/client.js';
import { forbidden, HttpError, notFound } from '../../http/errors.js';
import { recordAudit } from '../audit/audit.service.js';
import type { DbExecutor, DbTransaction } from '../auth/auth.repository.js';
import {
  answerCounts,
  answeredAthletes,
  assignmentsInRange,
  assignmentsOfTraining,
  assignmentsReaching,
  athletesReachedBy,
  attendanceSummaries,
  coachesOfGroups,
  customizedExclusionCounts,
  customizedExclusions,
  deleteAssignment as deleteAssignmentRows,
  deleteExclusion,
  exclusionsOf,
  feedbacksOf,
  findAssignment,
  findAssignments,
  findAthlete,
  findExclusion,
  hasAssignmentFeedback,
  hasAttendanceSession,
  insertAssignment,
  insertExclusion,
  isActiveLocation,
  lockAssignment,
  lockAssignmentForAttendance,
  lockAthleteForRestore,
  markSeen,
  personalizedCopies,
  personalizedCopiesCoverExclusions,
  reachedCounts,
  seenAssignmentIds,
  shareLockAthlete,
  shareLockGroup,
  updateAssignment as updateAssignmentRow,
  type AssignmentRecord,
  type AssignmentRow,
  type GroupCoachEntry,
  type PersonalizedCopy,
} from './assignments.repository.js';
import type {
  assignmentDetailSchema,
  assignmentSchema,
  assignmentWeekSchema,
  athleteWeekSchema,
  createAssignmentBodySchema,
  customizeResultSchema,
  excludeBodySchema,
  updateAssignmentBodySchema,
} from './assignments.schemas.js';
import { unreadByAssignment } from './feedback.repository.js';
import { feedbackView } from './feedback.views.js';
import {
  duplicateIn,
  readableTraining,
  shareLockedReadableTraining,
  todayOf,
  trainingView,
  type RequestMeta,
} from './trainings.service.js';

export interface AssignmentsDeps {
  db: Db;
  /** The clock for "today" and the current week in Rio Verde (M5-D9, D20). */
  now: () => Date;
}

type AssignmentView = z.input<typeof assignmentSchema>;

const ENTITY = 'assignment';
/** The exclusion reason customize writes (M5-D10). */
const CUSTOMIZED = 'customized';

export const assignmentNotFound = () =>
  notFound('assignment_not_found', 'Treino agendado não encontrado.');
const groupNotFound = () => notFound('group_not_found', 'Grupo não encontrado.');
const athleteNotFound = () => notFound('athlete_not_found', 'Atleta não encontrado.');
const exclusionNotFound = () =>
  notFound('exclusion_not_found', 'Este atleta não está excluído deste treino agendado.');
const groupInactive = () =>
  new HttpError(
    409,
    'group_inactive',
    'Este grupo está desativado e não recebe novos treinos. Reative o grupo antes.',
  );
const athleteInactive = () =>
  new HttpError(409, 'athlete_inactive', 'Este atleta está inativo e não recebe novos treinos.');
const invalidLocation = () =>
  new HttpError(400, 'invalid_location', 'Escolha um local ativo da lista.');
const invalidTimes = () =>
  new HttpError(400, 'invalid_time_range', 'O horário de término precisa ser depois do início.');
const assignmentHasFeedback = () =>
  new HttpError(
    409,
    'assignment_has_feedback',
    'Este treino agendado já tem respostas de atletas e não pode mais ser alterado.',
  );
const assignmentHasAttendance = () =>
  new HttpError(
    409,
    'assignment_has_attendance',
    'Este treino agendado já tem chamada e não pode ser excluído nem mudar de data. O horário e o local ainda podem mudar.',
  );
const athleteNotReached = () =>
  new HttpError(409, 'athlete_not_reached', 'Este treino não chega a este atleta.');
const personalizedTrainingExists = () =>
  new HttpError(
    409,
    'customized_training_exists',
    'Este atleta tem um treino personalizado neste dia. Exclua o treino personalizado antes de devolvê-lo ao treino do grupo.',
  );
const notAGroupAssignment = () =>
  new HttpError(
    409,
    'not_a_group_assignment',
    'Só é possível excluir ou personalizar atletas de um treino agendado para um grupo.',
  );
const coachRoleRequired = () =>
  forbidden(
    'coach_role_required',
    'Só quem tem o papel de treinador(a) personaliza treinos, pois a cópia precisa de um treinador responsável.',
  );

// Access

/** A loaded assignment with its target as the policies want it (M5-D8). */
export interface LoadedAssignment {
  record: AssignmentRecord;
  coaches: GroupCoachEntry[];
  ref: AssignmentRef;
}

/** The policy reference of an assignment, from its own columns and its group's coaches. */
export function assignmentRefOf(
  row: Pick<AssignmentRow, 'id' | 'groupId' | 'athleteId' | 'createdBy'>,
  coaches: readonly GroupCoachEntry[],
): AssignmentRef {
  const target: AssignmentTargetRef =
    row.groupId !== null
      ? {
          kind: 'group',
          group: {
            groupId: row.groupId,
            coaches: coaches
              .filter((coach) => coach.groupId === row.groupId)
              .map((coach) => ({ userId: coach.userId })),
          },
        }
      : { kind: 'athlete', athleteId: row.athleteId ?? '' };
  return { assignmentId: row.id, createdBy: row.createdBy, target };
}

export async function loadAll(
  db: DbExecutor,
  records: AssignmentRecord[],
): Promise<LoadedAssignment[]> {
  const groupIds = [
    ...new Set(records.flatMap((record) => (record.row.groupId ? [record.row.groupId] : []))),
  ];
  const coaches = await coachesOfGroups(db, groupIds);
  return records.map((record) => ({
    record,
    coaches: coaches.filter((coach) => coach.groupId === record.row.groupId),
    ref: assignmentRefOf(record.row, coaches),
  }));
}

export async function loadAssignment(
  db: DbExecutor,
  id: string,
): Promise<LoadedAssignment | undefined> {
  const record = await findAssignment(db, id);
  if (!record) return undefined;
  const [loaded] = await loadAll(db, [record]);
  return loaded;
}

/**
 * Loads the assignment for one of its managers (M5-D8); 404 to anyone else, since the
 * assignment, its group's roster and its answers are theirs only.
 */
export async function managedAssignment(
  db: DbExecutor,
  actor: Actor,
  id: string,
): Promise<LoadedAssignment> {
  const loaded = await loadAssignment(db, id);
  if (!loaded || !can(actor, 'assignments.read', loaded.ref)) throw assignmentNotFound();
  return loaded;
}

/**
 * Locks the assignment row, then loads it and checks the manager rule, inside `tx`: the "no
 * answer yet" check that follows holds until the write commits, because a feedback insert waits
 * on this lock (its foreign key).
 */
async function lockedAssignment(
  tx: DbTransaction,
  actor: Actor,
  id: string,
  action: 'assignments.update' | 'assignments.delete' | 'assignments.exclude',
): Promise<LoadedAssignment> {
  if (!(await lockAssignment(tx, id))) throw assignmentNotFound();
  const loaded = await managedAssignment(tx, actor, id);
  if (!can(actor, action, loaded.ref)) throw forbidden();
  return loaded;
}

// Roll call (M6)

/**
 * Locks the assignment `for no key update` and loads it, for opening its roll call (M6-D4):
 * undefined when it does not exist. The caller checks `attendance.open` on `ref`.
 */
export async function lockAssignmentForRollCall(
  tx: DbTransaction,
  id: string,
): Promise<LoadedAssignment | undefined> {
  if (!(await lockAssignmentForAttendance(tx, id))) return undefined;
  return loadAssignment(tx, id);
}

export interface ExpectedAthlete {
  athleteId: string;
  status: 'active' | 'on_leave';
  /** Excused from the group assignment by "Personalizar" onto a copy on the same date. */
  personalized: boolean;
}

/**
 * Who a roll call opened `today` expects (M6-D5): the athletes the assignment reaches (M5-D9,
 * `athletesReachedBy`) minus inactive ones, plus athletes excluded with reason `customized`
 * whose personalized copy is on the same date (they train with the group), never inactive or
 * deleted ones. By athlete id.
 */
export async function expectedAthletes(
  tx: DbExecutor,
  loaded: LoadedAssignment,
  today: string,
): Promise<ExpectedAthlete[]> {
  const { row } = loaded.record;
  const reached = await athletesReachedBy(tx, row.id, today);
  const expected = new Map<string, ExpectedAthlete>();
  for (const athlete of reached) {
    if (athlete.status === 'inactive') continue;
    expected.set(athlete.athleteId, {
      athleteId: athlete.athleteId,
      status: athlete.status,
      personalized: false,
    });
  }
  if (row.groupId !== null) {
    const customized = (await customizedExclusions(tx, row.id)).flatMap((athlete) =>
      athlete.status === 'inactive' ? [] : [{ ...athlete, status: athlete.status }],
    );
    const copies = await personalizedCopies(tx, {
      athleteIds: customized.map((athlete) => athlete.athleteId),
      date: row.date,
      trainingId: row.trainingId,
    });
    for (const athlete of customized) {
      if (!copies.get(athlete.athleteId)?.length) continue;
      expected.set(athlete.athleteId, {
        athleteId: athlete.athleteId,
        status: athlete.status,
        personalized: true,
      });
    }
  }
  return [...expected.values()].sort((a, b) => a.athleteId.localeCompare(b.athleteId));
}

// Views

/** `time` columns read back as `HH:MM:SS`; the API speaks `HH:MM`. */
const hhmm = (time: string | null): string | null => (time === null ? null : time.slice(0, 5));

function viewOf(loaded: LoadedAssignment): AssignmentView {
  const { record, coaches } = loaded;
  const { row } = record;
  return {
    id: row.id,
    date: row.date,
    startTime: hhmm(row.startTime),
    endTime: hhmm(row.endTime),
    location: record.location,
    training: record.training,
    target: record.group
      ? {
          kind: 'group',
          group: {
            ...record.group,
            coaches: coaches.map((coach) => ({ userId: coach.userId })),
          },
        }
      : {
          kind: 'athlete',
          athlete: record.athlete ?? { id: row.athleteId ?? '', fullName: '' },
        },
    createdBy: row.createdBy,
    createdAt: row.createdAt.toISOString(),
  };
}

async function viewById(db: DbExecutor, id: string): Promise<AssignmentView> {
  const loaded = await loadAssignment(db, id);
  if (!loaded) throw assignmentNotFound();
  return viewOf(loaded);
}

/** What the audit records of an assignment: ids and dates, never names. */
const auditFields = (row: AssignmentRow) => ({
  trainingId: row.trainingId,
  groupId: row.groupId,
  athleteId: row.athleteId,
  date: row.date,
  startTime: hhmm(row.startTime),
  endTime: hhmm(row.endTime),
  locationId: row.locationId,
});

async function ensureLocation(db: DbExecutor, locationId: string | null | undefined) {
  if (locationId && !(await isActiveLocation(db, locationId))) throw invalidLocation();
}

// Creating

/**
 * Checks the target to be (M5-D8): it exists (404), the actor may assign to it (403), and it is
 * active (409). Share-locks the group or athlete row so the checks hold until commit.
 */
async function checkTarget(
  tx: DbTransaction,
  actor: Actor,
  target: { groupId: string } | { athleteId: string },
): Promise<void> {
  if ('groupId' in target) {
    const group = await shareLockGroup(tx, target.groupId);
    if (!group) throw groupNotFound();
    const coaches = await coachesOfGroups(tx, [group.id]);
    const ref: AssignmentTargetRef = {
      kind: 'group',
      group: {
        groupId: group.id,
        coaches: coaches.map((coach) => ({ userId: coach.userId })),
      },
    };
    if (!can(actor, 'assignments.create', ref)) throw forbidden();
    if (!group.active) throw groupInactive();
    return;
  }
  const athlete = await shareLockAthlete(tx, target.athleteId);
  if (!athlete) throw athleteNotFound();
  if (!can(actor, 'assignments.create', { kind: 'athlete', athleteId: athlete.id })) {
    throw forbidden();
  }
  if (athlete.status === 'inactive') throw athleteInactive();
}

/** Inserts and audits one assignment; the caller checked everything. */
async function insertAudited(
  tx: DbTransaction,
  actor: Actor,
  values: Parameters<typeof insertAssignment>[1],
  meta: RequestMeta,
): Promise<AssignmentRow> {
  const row = await insertAssignment(tx, values);
  await recordAudit(tx, {
    actor,
    action: 'assignment.create',
    entity: ENTITY,
    entityId: row.id,
    after: auditFields(row),
    ip: meta.ip,
  });
  return row;
}

/** `POST /trainings/:id/assignments` (M5-D8): any training the actor reads, to one target. */
export async function createAssignment(
  deps: AssignmentsDeps,
  actor: Actor,
  trainingId: string,
  body: z.output<typeof createAssignmentBodySchema>,
  meta: RequestMeta,
): Promise<AssignmentView> {
  const id = await deps.db.transaction(async (tx) => {
    await shareLockedReadableTraining(tx, actor, trainingId, todayOf(deps));
    const target =
      body.groupId !== undefined ? { groupId: body.groupId } : { athleteId: body.athleteId ?? '' };
    await checkTarget(tx, actor, target);
    await ensureLocation(tx, body.locationId);
    const row = await insertAudited(
      tx,
      actor,
      {
        trainingId,
        groupId: body.groupId ?? null,
        athleteId: body.athleteId ?? null,
        date: body.date,
        startTime: body.startTime ?? null,
        endTime: body.endTime ?? null,
        locationId: body.locationId ?? null,
        createdBy: actor.userId,
      },
      meta,
    );
    return row.id;
  });
  return viewById(deps.db, id);
}

// Reading

/** `GET /trainings/:id/assignments`: the ones the actor manages (all of them for management). */
export async function listTrainingAssignments(
  deps: AssignmentsDeps,
  actor: Actor,
  trainingId: string,
): Promise<AssignmentView[]> {
  await readableTraining(deps.db, actor, trainingId, todayOf(deps));
  const loaded = await loadAll(deps.db, await assignmentsOfTraining(deps.db, trainingId));
  return loaded.filter((item) => can(actor, 'assignments.read', item.ref)).map(viewOf);
}

/** `GET /assignments/:id`: for its managers, with who it reaches and who answered (M5-D9). */
export async function getAssignment(
  deps: AssignmentsDeps,
  actor: Actor,
  id: string,
): Promise<z.input<typeof assignmentDetailSchema>> {
  const loaded = await managedAssignment(deps.db, actor, id);
  const [reached, answers, exclusions, hasFeedback] = await Promise.all([
    athletesReachedBy(deps.db, id, todayOf(deps)),
    answeredAthletes(deps.db, [id]),
    exclusionsOf(deps.db, id),
    hasAssignmentFeedback(deps.db, id),
  ]);
  const answered = new Set(answers.map((row) => row.athleteId));
  const lookup = {
    athleteIds: exclusions
      .filter((exclusion) => exclusion.reason === CUSTOMIZED)
      .map((exclusion) => exclusion.athleteId),
    date: loaded.record.row.date,
    trainingId: loaded.record.row.trainingId,
  };
  const [copies, owed] = await Promise.all([
    personalizedCopies(deps.db, lookup),
    customizedExclusionCounts(deps.db, lookup),
  ]);
  return {
    ...viewOf(loaded),
    reached: reached.map((athlete) => ({
      athleteId: athlete.athleteId,
      fullName: athlete.fullName,
      status: athlete.status,
      answered: answered.has(athlete.athleteId),
    })),
    exclusions: exclusions.map((exclusion) => ({
      ...exclusion,
      // Only `customized` exclusions were looked up, so any other reason finds nothing.
      personalized: linkedCopy(
        actor,
        copies.get(exclusion.athleteId) ?? [],
        owed.get(exclusion.athleteId) ?? 0,
      ),
    })),
    // What the caller may do with it, from the same policy the routes apply (DEV-184): the panel
    // has no coached list, so it cannot work these out itself. An answer still blocks both (409
    // `assignment_has_feedback`); the panel reads `hasFeedback` for that.
    canUpdate: can(actor, 'assignments.update', loaded.ref),
    canDelete: can(actor, 'assignments.delete', loaded.ref),
    hasFeedback,
  };
}

/**
 * The copy a `customized` exclusion links to (DEV-184): the first one, earliest created, that the
 * caller may open, else the first one with `canOpen: false` (the caller neither coaches the
 * athlete any more nor created it). Null when no copy is left, and when the copies are fewer than
 * the athlete's `customized` exclusions that day (`owed`): the restore would be accepted then
 * (`personalizedCopiesCoverExclusions`), so the panel must offer it (DEV-183).
 */
function linkedCopy(actor: Actor, copies: readonly PersonalizedCopy[], owed: number) {
  if (copies.length < owed) return null;
  const withAccess = copies.map((copy) => ({
    copy,
    canOpen: can(actor, 'assignments.read', {
      assignmentId: copy.assignmentId,
      createdBy: copy.createdBy,
      target: { kind: 'athlete', athleteId: copy.athleteId },
    }),
  }));
  const chosen = withAccess.find((entry) => entry.canOpen) ?? withAccess[0];
  if (!chosen) return null;
  return {
    assignmentId: chosen.copy.assignmentId,
    hasFeedback: chosen.copy.hasFeedback,
    canOpen: chosen.canOpen,
  };
}

/** The week asked for, or the current one in Rio Verde (M5-D20). */
function weekOf(deps: AssignmentsDeps, week: string | undefined) {
  const name = week ?? currentIsoWeek(deps.now());
  return { week: name, ...isoWeekRange(name) };
}

/**
 * `GET /assignments/week` ("Minha semana", M5-D20): the assignments the actor manages in the
 * week; every assignment for management and admin. Coaches see their groups' assignments and
 * the individual ones they created (M5-D8).
 */
export async function assignmentWeek(
  deps: AssignmentsDeps,
  actor: Actor,
  query: { week?: string | undefined; groupId?: string | undefined },
): Promise<z.input<typeof assignmentWeekSchema>> {
  if (!can(actor, 'assignments.readWeek')) throw forbidden();
  const range = weekOf(deps, query.week);
  // One week of the whole foundation is a few dozen rows: the manager rule itself picks the
  // actor's ones, so the policy stays the only place that decides (M5-D8).
  const records = await assignmentsInRange(deps.db, {
    from: range.start,
    to: range.end,
    groupId: query.groupId,
  });
  const loaded = (await loadAll(deps.db, records)).filter((item) =>
    can(actor, 'assignments.read', item.ref),
  );
  const ids = loaded.map((item) => item.record.row.id);
  const [reached, answered, unread, attendance] = await Promise.all([
    reachedCounts(deps.db, ids, todayOf(deps)),
    answerCounts(deps.db, ids),
    unreadByAssignment(deps.db, actor.userId, ids),
    attendanceSummaries(deps.db, ids),
  ]);
  return {
    ...range,
    assignments: loaded.map((item) => ({
      ...viewOf(item),
      reachedCount: reached.get(item.record.row.id) ?? 0,
      answeredCount: answered.get(item.record.row.id) ?? 0,
      unreadComments: unread.get(item.record.row.id) ?? 0,
      attendance: attendance.get(item.record.row.id) ?? null,
    })),
  };
}

/**
 * `GET /athletes/:id/week` (M5-D20): what reaches the athlete in the week, with the training
 * content, the seen flag and the athlete's own answer. Read by the athlete, linked guardians,
 * coaches who coach the athlete and management (`athleteWeek.read`); anyone else gets 404. The
 * answer (health-adjacent: pain, comment) is shown only where `feedback.read` allows it: the
 * family and that assignment's managers (M5-D14).
 */
export async function athleteWeek(
  deps: AssignmentsDeps,
  actor: Actor,
  athleteId: string,
  week: string | undefined,
): Promise<z.input<typeof athleteWeekSchema>> {
  const athlete = await findAthlete(deps.db, athleteId);
  if (!athlete || !can(actor, 'athleteWeek.read', { athleteId: athlete.id })) {
    throw athleteNotFound();
  }
  const range = weekOf(deps, week);
  const reaching = await assignmentsReaching(
    deps.db,
    athlete.id,
    range.start,
    range.end,
    todayOf(deps),
  );
  const ids = reaching.map((row) => row.assignmentId);
  const [loaded, seen, feedbacks, unread] = await Promise.all([
    findAssignments(deps.db, ids).then((records) => loadAll(deps.db, records)),
    seenAssignmentIds(deps.db, actor.userId, athlete.id, ids),
    feedbacksOf(deps.db, athlete.id, ids),
    unreadByAssignment(deps.db, actor.userId, ids, athlete.id),
  ]);
  const trainingIds = [...new Set(loaded.map((item) => item.record.row.trainingId))];
  const trainings = new Map(
    await Promise.all(
      trainingIds.map(async (id) => [id, await trainingView(deps.db, id)] as const),
    ),
  );
  return {
    athleteId: athlete.id,
    ...range,
    assignments: loaded.map((item) => {
      const { row } = item.record;
      const answer = feedbacks.find((entry) => entry.feedback.assignmentId === row.id);
      const readable = can(actor, 'feedback.read', { athleteId: athlete.id, assignment: item.ref });
      return {
        id: row.id,
        date: row.date,
        startTime: hhmm(row.startTime),
        endTime: hhmm(row.endTime),
        location: item.record.location,
        group: item.record.group
          ? { id: item.record.group.id, name: item.record.group.name }
          : null,
        training: trainings.get(row.trainingId) as NonNullable<ReturnType<typeof trainings.get>>,
        seen: seen.has(row.id),
        unreadComments: readable ? (unread.get(row.id) ?? 0) : 0,
        feedback: answer && readable ? feedbackView(answer.feedback, answer.results) : null,
      };
    }),
  };
}

// Changing

/**
 * `PATCH /assignments/:id`: when and where, while nobody answered (M5-D8). Once a roll call
 * exists the date is frozen (409 `assignment_has_attendance`, M6-D24); time and location still
 * change.
 */
export async function updateAssignment(
  deps: AssignmentsDeps,
  actor: Actor,
  id: string,
  body: z.output<typeof updateAssignmentBodySchema>,
  meta: RequestMeta,
): Promise<AssignmentView> {
  await deps.db.transaction(async (tx) => {
    const { record } = await lockedAssignment(tx, actor, id, 'assignments.update');
    if (await hasAssignmentFeedback(tx, id)) throw assignmentHasFeedback();
    const { row } = record;
    // M6-D24: checked under the lock, which an opening roll call also takes.
    if (body.date !== undefined && body.date !== row.date && (await hasAttendanceSession(tx, id))) {
      throw assignmentHasAttendance();
    }
    const next = {
      date: body.date ?? row.date,
      startTime: body.startTime === undefined ? hhmm(row.startTime) : body.startTime,
      endTime: body.endTime === undefined ? hhmm(row.endTime) : body.endTime,
      locationId: body.locationId === undefined ? row.locationId : body.locationId,
    };
    if (next.startTime && next.endTime && next.endTime <= next.startTime) throw invalidTimes();
    if (body.locationId !== undefined) await ensureLocation(tx, body.locationId);
    await updateAssignmentRow(tx, id, next);
    const before = auditFields(row);
    await recordAudit(tx, {
      actor,
      action: 'assignment.update',
      entity: ENTITY,
      entityId: id,
      before: {
        date: before.date,
        startTime: before.startTime,
        endTime: before.endTime,
        locationId: before.locationId,
      },
      after: next,
      ip: meta.ip,
    });
  });
  return viewById(deps.db, id);
}

/** `DELETE /assignments/:id`: only while nobody answered (M5-D8, D19) and with no roll call (M6-D24). */
export async function deleteAssignment(
  deps: AssignmentsDeps,
  actor: Actor,
  id: string,
  meta: RequestMeta,
): Promise<void> {
  await deps.db.transaction(async (tx) => {
    const { record } = await lockedAssignment(tx, actor, id, 'assignments.delete');
    if (await hasAssignmentFeedback(tx, id)) throw assignmentHasFeedback();
    if (await hasAttendanceSession(tx, id)) throw assignmentHasAttendance();
    await deleteAssignmentRows(tx, id);
    await recordAudit(tx, {
      actor,
      action: 'assignment.delete',
      entity: ENTITY,
      entityId: id,
      before: auditFields(record.row),
      ip: meta.ip,
    });
  });
}

/**
 * Excludes one reached athlete from a group assignment (M5-D10), under the assignment's lock:
 * the athlete must be reached now (409 `athlete_not_reached`) and must not have answered (409
 * `assignment_has_feedback`, the answer would be left behind). The reason is free text a coach
 * may fill with health details, so the audit records that it changed, never its value.
 */
async function excludeIn(
  tx: DbTransaction,
  actor: Actor,
  loaded: LoadedAssignment,
  athleteId: string,
  reason: string | null,
  meta: RequestMeta,
  today: string,
): Promise<void> {
  const id = loaded.record.row.id;
  if (loaded.record.row.groupId === null) throw notAGroupAssignment();
  const reached = await athletesReachedBy(tx, id, today);
  if (!reached.some((athlete) => athlete.athleteId === athleteId)) throw athleteNotReached();
  if (await hasAssignmentFeedback(tx, id, athleteId)) throw assignmentHasFeedback();
  await insertExclusion(tx, { assignmentId: id, athleteId, reason });
  await recordAudit(tx, {
    actor,
    action: 'assignment.exclude',
    entity: ENTITY,
    entityId: id,
    after: { athleteId, reason },
    sensitiveFields: ['reason'],
    ip: meta.ip,
  });
}

/** `POST /assignments/:id/exclusions` (M5-D10). */
export async function excludeAthlete(
  deps: AssignmentsDeps,
  actor: Actor,
  id: string,
  body: z.output<typeof excludeBodySchema>,
  meta: RequestMeta,
): Promise<void> {
  await deps.db.transaction(async (tx) => {
    const loaded = await lockedAssignment(tx, actor, id, 'assignments.exclude');
    await excludeIn(tx, actor, loaded, body.athleteId, body.reason ?? null, meta, todayOf(deps));
  });
}

/**
 * `DELETE /assignments/:id/exclusions/:athleteId`: the athlete is reached again (M5-D10). An
 * exclusion left by "Personalizar" is not restored while the athlete's copies of this training
 * on that date are at least as many as their `customized` exclusions from its group assignments
 * that day (409 `customized_training_exists`, DEV-181, DEV-184): the athlete would get a training
 * twice. Deleting a personalized one first lifts the refusal. The athlete row is locked after the
 * assignment's, so two restores of the same athlete from two groups count one after the other.
 */
export async function restoreAthlete(
  deps: AssignmentsDeps,
  actor: Actor,
  id: string,
  athleteId: string,
  meta: RequestMeta,
): Promise<void> {
  await deps.db.transaction(async (tx) => {
    const { record } = await lockedAssignment(tx, actor, id, 'assignments.exclude');
    const exclusion = await findExclusion(tx, id, athleteId);
    if (!exclusion) throw exclusionNotFound();
    if (exclusion.reason === CUSTOMIZED) await lockAthleteForRestore(tx, athleteId);
    if (
      exclusion.reason === CUSTOMIZED &&
      (await personalizedCopiesCoverExclusions(tx, {
        athleteId,
        date: record.row.date,
        trainingId: record.row.trainingId,
      }))
    ) {
      throw personalizedTrainingExists();
    }
    await deleteExclusion(tx, id, athleteId);
    await recordAudit(tx, {
      actor,
      action: 'assignment.restore',
      entity: ENTITY,
      entityId: id,
      before: { athleteId, reason: exclusion.reason },
      after: { athleteId },
      keyFields: ['athleteId'],
      sensitiveFields: ['reason'],
      ip: meta.ip,
    });
  });
}

/**
 * `POST /assignments/:id/customize` (M5-D10), in one transaction: duplicate the training (the
 * acting coach owns the copy), assign the copy to the athlete on the same date, time and
 * location, and exclude the athlete from the group assignment with reason `customized`. Any
 * failure rolls everything back. Management without the coach role answers 403: the copy needs
 * a coach owner.
 */
export async function customizeForAthlete(
  deps: AssignmentsDeps,
  actor: Actor,
  id: string,
  athleteId: string,
  meta: RequestMeta,
): Promise<z.input<typeof customizeResultSchema>> {
  const today = todayOf(deps);
  return deps.db.transaction(async (tx) => {
    if (!(await lockAssignment(tx, id))) throw assignmentNotFound();
    const loaded = await managedAssignment(tx, actor, id);
    if (!can(actor, 'assignments.customize', loaded.ref)) throw coachRoleRequired();
    const { row } = loaded.record;
    if (row.groupId === null) throw notAGroupAssignment();
    const reached = await athletesReachedBy(tx, id, today);
    if (!reached.some((athlete) => athlete.athleteId === athleteId)) throw athleteNotReached();
    if (await hasAssignmentFeedback(tx, id, athleteId)) throw assignmentHasFeedback();
    await checkTarget(tx, actor, { athleteId });

    const trainingId = await duplicateIn(tx, actor, row.trainingId, meta, today);
    const copy = await insertAudited(
      tx,
      actor,
      {
        trainingId,
        groupId: null,
        athleteId,
        date: row.date,
        startTime: row.startTime,
        endTime: row.endTime,
        locationId: row.locationId,
        createdBy: actor.userId,
      },
      meta,
    );
    await excludeIn(tx, actor, loaded, athleteId, CUSTOMIZED, meta, today);
    return { trainingId, assignmentId: copy.id };
  });
}

/**
 * `POST /assignments/:id/seen` (M5-D22, per athlete since DEV-324): the actor opened the
 * assignment. Its managers and anyone acting for an athlete it reaches; 404 to everyone else.
 * The marker is kept per athlete: the query names one reached athlete the actor may read (404
 * otherwise). Without one, a family member marks the athletes it acts for that the
 * assignment reaches, and a manager marks the reached athletes it may read.
 */
export async function markAssignmentSeen(
  deps: AssignmentsDeps,
  actor: Actor,
  id: string,
  athleteId?: string,
): Promise<void> {
  const loaded = await loadAssignment(deps.db, id);
  if (!loaded) throw assignmentNotFound();
  const reached = await athletesReachedBy(deps.db, id, todayOf(deps));
  const isFamilyOf = (reachedId: string) =>
    actor.derived.athleteIds.includes(reachedId) ||
    actor.derived.guardianOfAthleteIds.includes(reachedId);
  const family = reached.filter((athlete) => isFamilyOf(athlete.athleteId));
  if (!can(actor, 'assignments.read', loaded.ref) && family.length === 0) {
    throw assignmentNotFound();
  }
  const readable = reached.filter((athlete) =>
    can(actor, 'athleteWeek.read', { athleteId: athlete.athleteId }),
  );
  let targets: string[];
  if (athleteId !== undefined) {
    if (!readable.some((athlete) => athlete.athleteId === athleteId)) throw assignmentNotFound();
    targets = [athleteId];
  } else {
    targets = (family.length > 0 ? family : readable).map((athlete) => athlete.athleteId);
  }
  await markSeen(deps.db, actor.userId, id, targets, deps.now());
}
