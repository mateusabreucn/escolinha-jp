import { and, asc, count, eq, gte, inArray, lte, sql, type SQL } from 'drizzle-orm';
import {
  athletes,
  attendanceSessions,
  coaches,
  groupCoaches,
  groups,
  locations,
  people,
  trainingAssignmentExclusions,
  trainingAssignments,
  trainingFeedbacks,
  trainingItemResults,
  trainings,
  trainingViews,
} from '../../db/schema/index.js';
import type { DbExecutor, DbTransaction } from '../auth/auth.repository.js';
import { localDay } from '../../lib/rio-verde-date.js';

export type AssignmentRow = typeof trainingAssignments.$inferSelect;
export type AthleteStatus = (typeof athletes.$inferSelect)['status'];
export type FeedbackRow = typeof trainingFeedbacks.$inferSelect;
export type ResultRow = typeof trainingItemResults.$inferSelect;

// Reach (M5-D9)

/**
 * Every (assignment, athlete) pair the assignments matching `where` reach, as SQL: a group
 * assignment reaches each athlete with a stay in the group open on the assignment's date
 * (`joined_at ≤ date` and (`left_at` empty or `left_at > date`)), minus its exclusions; an
 * individual assignment reaches its athlete. An assignment also always reaches an athlete who
 * already answered it, whatever happened to the membership afterwards (DEV-181): a leave, even
 * backdated or undone on the day of joining, never hides an answered training. An exclusion
 * still wins over an answer (the API refuses to exclude after an answer, so the two only meet
 * through a race). `inactive` athletes only on dates up to `today`
 * (history, never the future); athletes whose person was deleted never. Dates are Rio Verde
 * calendar dates (`date` columns), so no time zone enters the comparison. `union` gives each
 * pair once, whatever the number of stays covering the date. `where` may only name `ta`.
 */
function reachSql(where: SQL, today: string): SQL {
  return sql`
    select reach.assignment_id, reach.athlete_id
    from (
      select ta.id as assignment_id, ta.date, gm.athlete_id
      from training_assignments ta
      join group_members gm
        on gm.group_id = ta.group_id
       and gm.joined_at <= ta.date
       and (gm.left_at is null or gm.left_at > ta.date)
      where ${where}
        and not exists (
          select 1 from training_assignment_exclusions x
          where x.assignment_id = ta.id and x.athlete_id = gm.athlete_id
        )
      union
      select ta.id, ta.date, ta.athlete_id
      from training_assignments ta
      where ta.athlete_id is not null and ${where}
      union
      select ta.id, ta.date, fb.athlete_id
      from training_assignments ta
      join training_feedbacks fb on fb.assignment_id = ta.id
      where ${where}
        and not exists (
          select 1 from training_assignment_exclusions x
          where x.assignment_id = ta.id and x.athlete_id = fb.athlete_id
        )
    ) reach
    join athletes a on a.id = reach.athlete_id
    join people p on p.id = a.person_id
    where p.deleted_at is null
      and (a.status <> 'inactive' or reach.date <= ${today}::date)
  `;
}

/**
 * Every (assignment_id, athlete_id) pair of every date, by the rule above, for a query that shows
 * an athlete's assignments among other things (the conversation, DEV-351). Filter it by
 * `athlete_id` outside.
 */
export const reachedPairsSql = (today: string): SQL => reachSql(sql`true`, today);

export interface ReachedAthlete {
  athleteId: string;
  fullName: string;
  status: AthleteStatus;
}

/**
 * The athletes an assignment reaches (M5-D9), each once, by name. Exported for M6 (roll call).
 * `today` is the Rio Verde calendar day; it defaults to the real one.
 */
export async function athletesReachedBy(
  db: DbExecutor,
  assignmentId: string,
  today: string = localDay(new Date()),
): Promise<ReachedAthlete[]> {
  const rows = await db.execute<{ athlete_id: string; full_name: string; status: AthleteStatus }>(
    sql`
      select r.athlete_id, p.full_name, a.status
      from (${reachSql(sql`ta.id = ${assignmentId}`, today)}) r
      join athletes a on a.id = r.athlete_id
      join people p on p.id = a.person_id
      order by p.full_name, r.athlete_id
    `,
  );
  return rows.map((row) => ({
    athleteId: row.athlete_id,
    fullName: row.full_name,
    status: row.status,
  }));
}

export interface ReachingAssignment {
  assignmentId: string;
  date: string;
}

/**
 * The assignments that reach an athlete between `from` and `to` (inclusive calendar dates), each
 * once, by date, start time and id (M5-D9). Exported for M6.
 */
export async function assignmentsReaching(
  db: DbExecutor,
  athleteId: string,
  from: string,
  to: string,
  today: string = localDay(new Date()),
): Promise<ReachingAssignment[]> {
  const rows = await db.execute<{ assignment_id: string; date: string }>(
    sql`
      select ta.id as assignment_id, ta.date::text as date
      from (${reachSql(sql`ta.date between ${from}::date and ${to}::date`, today)}) r
      join training_assignments ta on ta.id = r.assignment_id
      where r.athlete_id = ${athleteId}
      order by ta.date, ta.start_time nulls first, ta.id
    `,
  );
  return rows.map((row) => ({ assignmentId: row.assignment_id, date: row.date }));
}

/** Among `athleteIds`, the ones some assignment of the training reaches (M5-D5, D9). */
export async function athletesReachedByTraining(
  db: DbExecutor,
  trainingId: string,
  athleteIds: readonly string[],
  today: string,
): Promise<string[]> {
  if (athleteIds.length === 0) return [];
  const rows = await db.execute<{ athlete_id: string }>(
    sql`
      select distinct r.athlete_id
      from (${reachSql(sql`ta.training_id = ${trainingId}`, today)}) r
      where r.athlete_id in (${sql.join(
        athleteIds.map((id) => sql`${id}::uuid`),
        sql`, `,
      )})
    `,
  );
  return rows.map((row) => row.athlete_id);
}

// Assignments

/** An assignment with what its views and its policy reference need. */
export interface AssignmentRecord {
  row: AssignmentRow;
  training: { id: string; title: string; mode: (typeof trainings.$inferSelect)['mode'] };
  group: { id: string; name: string; color: string | null; active: boolean } | null;
  athlete: { id: string; fullName: string } | null;
  location: { id: string; name: string } | null;
}

function selectRecords(db: DbExecutor) {
  return db
    .select({
      row: trainingAssignments,
      trainingTitle: trainings.title,
      trainingMode: trainings.mode,
      groupName: groups.name,
      groupColor: groups.color,
      groupActive: groups.active,
      athleteName: people.fullName,
      locationName: locations.name,
    })
    .from(trainingAssignments)
    .innerJoin(trainings, eq(trainings.id, trainingAssignments.trainingId))
    .leftJoin(groups, eq(groups.id, trainingAssignments.groupId))
    .leftJoin(athletes, eq(athletes.id, trainingAssignments.athleteId))
    .leftJoin(people, eq(people.id, athletes.personId))
    .leftJoin(locations, eq(locations.id, trainingAssignments.locationId));
}

type Selected = Awaited<ReturnType<ReturnType<typeof selectRecords>['where']>>[number];

function recordOf(selected: Selected): AssignmentRecord {
  const { row } = selected;
  return {
    row,
    training: { id: row.trainingId, title: selected.trainingTitle, mode: selected.trainingMode },
    group:
      row.groupId === null || selected.groupName === null || selected.groupActive === null
        ? null
        : {
            id: row.groupId,
            name: selected.groupName,
            color: selected.groupColor,
            active: selected.groupActive,
          },
    athlete:
      row.athleteId === null || selected.athleteName === null
        ? null
        : { id: row.athleteId, fullName: selected.athleteName },
    location:
      row.locationId === null || selected.locationName === null
        ? null
        : { id: row.locationId, name: selected.locationName },
  };
}

const ORDER = [
  asc(trainingAssignments.date),
  sql`${trainingAssignments.startTime} asc nulls first`,
  asc(trainingAssignments.id),
];

export async function findAssignment(
  db: DbExecutor,
  id: string,
): Promise<AssignmentRecord | undefined> {
  const [selected] = await selectRecords(db).where(eq(trainingAssignments.id, id));
  return selected ? recordOf(selected) : undefined;
}

export async function findAssignments(
  db: DbExecutor,
  ids: readonly string[],
): Promise<AssignmentRecord[]> {
  if (ids.length === 0) return [];
  const rows = await selectRecords(db)
    .where(inArray(trainingAssignments.id, [...ids]))
    .orderBy(...ORDER);
  return rows.map(recordOf);
}

export async function assignmentsOfTraining(
  db: DbExecutor,
  trainingId: string,
): Promise<AssignmentRecord[]> {
  const rows = await selectRecords(db)
    .where(eq(trainingAssignments.trainingId, trainingId))
    .orderBy(...ORDER);
  return rows.map(recordOf);
}

/** The assignments dated in [from, to] (inclusive), optionally of one group. */
export async function assignmentsInRange(
  db: DbExecutor,
  filter: { from: string; to: string; groupId?: string | undefined },
): Promise<AssignmentRecord[]> {
  const conditions: SQL[] = [
    gte(trainingAssignments.date, filter.from),
    lte(trainingAssignments.date, filter.to),
  ];
  if (filter.groupId) conditions.push(eq(trainingAssignments.groupId, filter.groupId));
  const rows = await selectRecords(db)
    .where(and(...conditions))
    .orderBy(...ORDER);
  return rows.map(recordOf);
}

/**
 * Locks the assignment row until the transaction ends. A feedback insert (its foreign key takes
 * a key-share lock on this row) waits for it, so the "no feedback yet" check made under this
 * lock still holds when the edit, delete, exclusion or customize commits (M5-D8, D10).
 */
export async function lockAssignment(tx: DbTransaction, id: string): Promise<boolean> {
  const [row] = await tx
    .select({ id: trainingAssignments.id })
    .from(trainingAssignments)
    .where(eq(trainingAssignments.id, id))
    .for('update');
  return row !== undefined;
}

/**
 * Locks the assignment row `for no key update` while its roll call opens (M6-D4, D5): a second
 * open waits, and so do an edit or a delete (both lock `for update`), which then see the session
 * and refuse (M6-D24). The session's own foreign key (key share) does not conflict with it.
 */
export async function lockAssignmentForAttendance(tx: DbTransaction, id: string): Promise<boolean> {
  const [row] = await tx
    .select({ id: trainingAssignments.id })
    .from(trainingAssignments)
    .where(eq(trainingAssignments.id, id))
    .for('no key update');
  return row !== undefined;
}

/** Whether the assignment has a roll call (M6-D24): its date is frozen and it cannot be deleted. */
export async function hasAttendanceSession(db: DbExecutor, assignmentId: string): Promise<boolean> {
  const [row] = await db
    .select({ id: attendanceSessions.id })
    .from(attendanceSessions)
    .where(eq(attendanceSessions.assignmentId, assignmentId));
  return row !== undefined;
}

export interface AttendanceSummary {
  sessionId: string;
  /**
   * Listed records with a status (an athlete on leave enters excused, so counts as marked) or with
   * an accepted justification covering the session's day (M6-D15, as the roll call screen reads).
   */
  marked: number;
  /** Listed records: not removed, person not deleted (M6-D9, D25). */
  expected: number;
}

/** The roll call summary of each assignment that has one, in one query ("Minha semana"). */
export async function attendanceSummaries(
  db: DbExecutor,
  assignmentIds: readonly string[],
): Promise<Map<string, AttendanceSummary>> {
  if (assignmentIds.length === 0) return new Map();
  const rows = await db.execute<{
    assignment_id: string;
    session_id: string;
    marked: number;
    expected: number;
  }>(sql`
    select
      s.assignment_id,
      s.id as session_id,
      count(r.athlete_id) filter (
        where r.status is not null
          or exists (
            select 1 from attendance_justifications j
            where j.athlete_id = r.athlete_id
              and j.status = 'accepted'
              and j.from_date <= s.date
              and j.to_date >= s.date
          )
      )::int as marked,
      count(r.athlete_id)::int as expected
    from attendance_sessions s
    left join (
      attendance_records r
      join athletes a on a.id = r.athlete_id
      join people p on p.id = a.person_id and p.deleted_at is null
    ) on r.session_id = s.id and r.removed_at is null
    where s.assignment_id in (${sql.join(
      assignmentIds.map((id) => sql`${id}::uuid`),
      sql`, `,
    )})
    group by s.assignment_id, s.id
  `);
  return new Map(
    rows.map((row) => [
      row.assignment_id,
      { sessionId: row.session_id, marked: row.marked, expected: row.expected },
    ]),
  );
}

/**
 * The athletes excluded from the assignment with reason `customized` (M5-D10), with their
 * status; athletes whose person was deleted are left out.
 */
export async function customizedExclusions(
  db: DbExecutor,
  assignmentId: string,
): Promise<{ athleteId: string; status: AthleteStatus }[]> {
  return db
    .select({ athleteId: trainingAssignmentExclusions.athleteId, status: athletes.status })
    .from(trainingAssignmentExclusions)
    .innerJoin(athletes, eq(athletes.id, trainingAssignmentExclusions.athleteId))
    .innerJoin(people, eq(people.id, athletes.personId))
    .where(
      and(
        eq(trainingAssignmentExclusions.assignmentId, assignmentId),
        eq(trainingAssignmentExclusions.reason, 'customized'),
        sql`${people.deletedAt} is null`,
      ),
    )
    .orderBy(asc(trainingAssignmentExclusions.athleteId));
}

/** Any answer to the assignment, or only `athleteId`'s when given. */
export async function hasAssignmentFeedback(
  db: DbExecutor,
  assignmentId: string,
  athleteId?: string,
): Promise<boolean> {
  const conditions = [eq(trainingFeedbacks.assignmentId, assignmentId)];
  if (athleteId) conditions.push(eq(trainingFeedbacks.athleteId, athleteId));
  const [row] = await db
    .select({ id: trainingFeedbacks.id })
    .from(trainingFeedbacks)
    .where(and(...conditions))
    .limit(1);
  return row !== undefined;
}

/** The athletes who answered each assignment. */
export async function answeredAthletes(
  db: DbExecutor,
  assignmentIds: readonly string[],
): Promise<{ assignmentId: string; athleteId: string }[]> {
  if (assignmentIds.length === 0) return [];
  return db
    .select({
      assignmentId: trainingFeedbacks.assignmentId,
      athleteId: trainingFeedbacks.athleteId,
    })
    .from(trainingFeedbacks)
    .where(inArray(trainingFeedbacks.assignmentId, [...assignmentIds]));
}

/** How many athletes each assignment reaches (M5-D9), for the week lists. */
export async function reachedCounts(
  db: DbExecutor,
  assignmentIds: readonly string[],
  today: string,
): Promise<Map<string, number>> {
  if (assignmentIds.length === 0) return new Map();
  const rows = await db.execute<{ assignment_id: string; n: number }>(
    sql`
      select r.assignment_id, count(*)::int as n
      from (${reachSql(
        sql`ta.id in (${sql.join(
          assignmentIds.map((id) => sql`${id}::uuid`),
          sql`, `,
        )})`,
        today,
      )}) r
      group by r.assignment_id
    `,
  );
  return new Map(rows.map((row) => [row.assignment_id, row.n]));
}

export async function answerCounts(
  db: DbExecutor,
  assignmentIds: readonly string[],
): Promise<Map<string, number>> {
  if (assignmentIds.length === 0) return new Map();
  const rows = await db
    .select({ assignmentId: trainingFeedbacks.assignmentId, n: count() })
    .from(trainingFeedbacks)
    .where(inArray(trainingFeedbacks.assignmentId, [...assignmentIds]))
    .groupBy(trainingFeedbacks.assignmentId);
  return new Map(rows.map((row) => [row.assignmentId, row.n]));
}

export interface ExclusionRecord {
  athleteId: string;
  fullName: string;
  reason: string | null;
}

export async function exclusionsOf(
  db: DbExecutor,
  assignmentId: string,
): Promise<ExclusionRecord[]> {
  return db
    .select({
      athleteId: trainingAssignmentExclusions.athleteId,
      fullName: people.fullName,
      reason: trainingAssignmentExclusions.reason,
    })
    .from(trainingAssignmentExclusions)
    .innerJoin(athletes, eq(athletes.id, trainingAssignmentExclusions.athleteId))
    .innerJoin(people, eq(people.id, athletes.personId))
    .where(eq(trainingAssignmentExclusions.assignmentId, assignmentId))
    .orderBy(asc(people.fullName), asc(trainingAssignmentExclusions.athleteId));
}

/**
 * Whether restoring a `customized` exclusion would give the athlete a training twice (M5-D10 as
 * amended by DEV-184): the athlete's individual assignments on `date` that use a copy of
 * `trainingId` (a training whose `source_training_id` is it, as "Personalizar" leaves behind)
 * are at least as many as the athlete's `customized` exclusions from group assignments of
 * `trainingId` on that date, the one being restored included. Each copy stands in for one of
 * those group assignments; which one is not recorded, so only the counts are compared.
 */
export async function personalizedCopiesCoverExclusions(
  db: DbExecutor,
  filter: { athleteId: string; date: string; trainingId: string },
): Promise<boolean> {
  const [row] = await db.execute<{ covered: boolean }>(sql`
    select
      (select count(*)
         from training_assignments ta
         join trainings t on t.id = ta.training_id
        where ta.athlete_id = ${filter.athleteId}
          and ta.date = ${filter.date}::date
          and t.source_training_id = ${filter.trainingId})
      >=
      (select count(*)
         from training_assignment_exclusions x
         join training_assignments ta on ta.id = x.assignment_id
        where x.athlete_id = ${filter.athleteId}
          and x.reason = 'customized'
          and ta.group_id is not null
          and ta.date = ${filter.date}::date
          and ta.training_id = ${filter.trainingId})
      as covered
  `);
  return row?.covered === true;
}

/**
 * For each athlete, how many `customized` exclusions they have from group assignments of
 * `trainingId` on `date`: the number the copies are compared with, as in
 * `personalizedCopiesCoverExclusions` (DEV-183).
 */
export async function customizedExclusionCounts(
  db: DbExecutor,
  filter: { athleteIds: readonly string[]; date: string; trainingId: string },
): Promise<Map<string, number>> {
  const counts = new Map<string, number>();
  if (filter.athleteIds.length === 0) return counts;
  const rows = await db.execute<{ athlete_id: string; n: number }>(sql`
    select x.athlete_id, count(*)::int as n
    from training_assignment_exclusions x
    join training_assignments ta on ta.id = x.assignment_id
    where x.athlete_id in (${sql.join(
      filter.athleteIds.map((id) => sql`${id}::uuid`),
      sql`, `,
    )})
      and x.reason = 'customized'
      and ta.group_id is not null
      and ta.date = ${filter.date}::date
      and ta.training_id = ${filter.trainingId}
    group by x.athlete_id
  `);
  for (const row of rows) counts.set(row.athlete_id, row.n);
  return counts;
}

export interface PersonalizedCopy {
  athleteId: string;
  assignmentId: string;
  /** The user who created the copy: with the athlete, what the manager rule reads (M5-D8). */
  createdBy: string | null;
  /** The athlete answered the copy: it can no longer be edited or deleted (M5-D19). */
  hasFeedback: boolean;
}

/**
 * For each athlete, every individual assignment on `date` that uses a copy of `trainingId`
 * (DEV-184), earliest created first: the service links a `customized` exclusion to the first
 * one the caller may open.
 */
export async function personalizedCopies(
  db: DbExecutor,
  filter: { athleteIds: readonly string[]; date: string; trainingId: string },
): Promise<Map<string, PersonalizedCopy[]>> {
  const copies = new Map<string, PersonalizedCopy[]>();
  if (filter.athleteIds.length === 0) return copies;
  const rows = await db.execute<{
    athlete_id: string;
    assignment_id: string;
    created_by: string | null;
    answered: boolean;
  }>(
    sql`
      select
        ta.athlete_id, ta.id as assignment_id, ta.created_by,
        exists (select 1 from training_feedbacks fb where fb.assignment_id = ta.id) as answered
      from training_assignments ta
      join trainings t on t.id = ta.training_id
      where ta.athlete_id in (${sql.join(
        filter.athleteIds.map((id) => sql`${id}::uuid`),
        sql`, `,
      )})
        and ta.date = ${filter.date}::date
        and t.source_training_id = ${filter.trainingId}
      order by ta.athlete_id, ta.created_at, ta.id
    `,
  );
  for (const row of rows) {
    const list = copies.get(row.athlete_id) ?? [];
    list.push({
      athleteId: row.athlete_id,
      assignmentId: row.assignment_id,
      createdBy: row.created_by,
      hasFeedback: row.answered,
    });
    copies.set(row.athlete_id, list);
  }
  return copies;
}

export async function findExclusion(
  db: DbExecutor,
  assignmentId: string,
  athleteId: string,
): Promise<{ reason: string | null } | undefined> {
  const [row] = await db
    .select({ reason: trainingAssignmentExclusions.reason })
    .from(trainingAssignmentExclusions)
    .where(
      and(
        eq(trainingAssignmentExclusions.assignmentId, assignmentId),
        eq(trainingAssignmentExclusions.athleteId, athleteId),
      ),
    );
  return row;
}

// Targets

export interface GroupCoachEntry {
  groupId: string;
  userId: string;
}

/** The coaches on each group, by the user behind them (what the policies compare). */
export async function coachesOfGroups(
  db: DbExecutor,
  groupIds: readonly string[],
): Promise<GroupCoachEntry[]> {
  if (groupIds.length === 0) return [];
  return db
    .select({ groupId: groupCoaches.groupId, userId: coaches.userId })
    .from(groupCoaches)
    .innerJoin(coaches, eq(coaches.id, groupCoaches.coachId))
    .where(inArray(groupCoaches.groupId, [...groupIds]))
    .orderBy(asc(groupCoaches.groupId), asc(coaches.userId));
}

/**
 * The group, share-locked until the transaction ends: a deactivation or a coach change (both
 * lock the row for update) waits, so the checks made on it hold at commit.
 */
export async function shareLockGroup(
  tx: DbTransaction,
  id: string,
): Promise<{ id: string; active: boolean } | undefined> {
  const [row] = await tx
    .select({ id: groups.id, active: groups.active })
    .from(groups)
    .where(eq(groups.id, id))
    .for('share');
  return row;
}

/** The athlete (person not deleted), share-locked until the transaction ends. */
export async function shareLockAthlete(
  tx: DbTransaction,
  id: string,
): Promise<{ id: string; status: AthleteStatus } | undefined> {
  const [row] = await tx
    .select({ id: athletes.id, status: athletes.status })
    .from(athletes)
    .innerJoin(people, eq(people.id, athletes.personId))
    .where(and(eq(athletes.id, id), sql`${people.deletedAt} is null`))
    .for('share', { of: athletes });
  return row;
}

/**
 * Locks the athlete row for the rest of the transaction (`for no key update`), taken after the
 * assignment's lock. Two restores of the same athlete from two group assignments lock different
 * assignment rows, so without this both could count the same copy and both pass (DEV-184). It
 * also waits for a "Personalizar" of that athlete (`shareLockAthlete`) and makes it wait, but
 * not answers or other rows that only reference the athlete (their key-share lock does not
 * conflict).
 */
export async function lockAthleteForRestore(tx: DbTransaction, id: string): Promise<void> {
  await tx
    .select({ id: athletes.id })
    .from(athletes)
    .where(eq(athletes.id, id))
    .for('no key update');
}

/** The athlete (person not deleted), for an athlete-scoped read. */
export async function findAthlete(db: DbExecutor, id: string): Promise<{ id: string } | undefined> {
  const [row] = await db
    .select({ id: athletes.id })
    .from(athletes)
    .innerJoin(people, eq(people.id, athletes.personId))
    .where(and(eq(athletes.id, id), sql`${people.deletedAt} is null`));
  return row;
}

export async function isActiveLocation(db: DbExecutor, id: string): Promise<boolean> {
  const [row] = await db
    .select({ id: locations.id })
    .from(locations)
    .where(and(eq(locations.id, id), eq(locations.active, true)));
  return row !== undefined;
}

// Writing

export interface AssignmentValues {
  date: string;
  startTime: string | null;
  endTime: string | null;
  locationId: string | null;
}

export async function insertAssignment(
  tx: DbTransaction,
  values: AssignmentValues & {
    trainingId: string;
    groupId: string | null;
    athleteId: string | null;
    createdBy: string;
  },
): Promise<AssignmentRow> {
  const [row] = await tx.insert(trainingAssignments).values(values).returning();
  if (!row) throw new Error('assignment insert returned nothing');
  return row;
}

export async function updateAssignment(
  tx: DbTransaction,
  id: string,
  values: AssignmentValues,
): Promise<void> {
  await tx.update(trainingAssignments).set(values).where(eq(trainingAssignments.id, id));
}

/** Deletes an assignment nobody answered (M5-D19) with its exclusions and seen markers. */
export async function deleteAssignment(tx: DbTransaction, id: string): Promise<void> {
  await tx
    .delete(trainingAssignmentExclusions)
    .where(eq(trainingAssignmentExclusions.assignmentId, id));
  await tx.delete(trainingViews).where(eq(trainingViews.assignmentId, id));
  await tx.delete(trainingAssignments).where(eq(trainingAssignments.id, id));
}

export async function insertExclusion(
  tx: DbTransaction,
  values: { assignmentId: string; athleteId: string; reason: string | null },
): Promise<void> {
  await tx.insert(trainingAssignmentExclusions).values(values);
}

export async function deleteExclusion(
  tx: DbTransaction,
  assignmentId: string,
  athleteId: string,
): Promise<void> {
  await tx
    .delete(trainingAssignmentExclusions)
    .where(
      and(
        eq(trainingAssignmentExclusions.assignmentId, assignmentId),
        eq(trainingAssignmentExclusions.athleteId, athleteId),
      ),
    );
}

// Seen markers (M5-D22)

export async function markSeen(
  db: DbExecutor,
  userId: string,
  assignmentId: string,
  athleteIds: readonly string[],
  at: Date,
): Promise<void> {
  if (athleteIds.length === 0) return;
  await db
    .insert(trainingViews)
    .values(athleteIds.map((athleteId) => ({ userId, assignmentId, athleteId, seenAt: at })))
    .onConflictDoUpdate({
      target: [trainingViews.userId, trainingViews.assignmentId, trainingViews.athleteId],
      set: { seenAt: at },
    });
}

/** Among `assignmentIds`, the ones `userId` opened for `athleteId`. */
export async function seenAssignmentIds(
  db: DbExecutor,
  userId: string,
  athleteId: string,
  assignmentIds: readonly string[],
): Promise<Set<string>> {
  if (assignmentIds.length === 0) return new Set();
  const rows = await db
    .select({ assignmentId: trainingViews.assignmentId })
    .from(trainingViews)
    .where(
      and(
        eq(trainingViews.userId, userId),
        eq(trainingViews.athleteId, athleteId),
        inArray(trainingViews.assignmentId, [...assignmentIds]),
      ),
    );
  return new Set(rows.map((row) => row.assignmentId));
}

// Feedback of one athlete (read only here; DEV-162 writes it)

export async function feedbacksOf(
  db: DbExecutor,
  athleteId: string,
  assignmentIds: readonly string[],
): Promise<{ feedback: FeedbackRow; results: ResultRow[] }[]> {
  if (assignmentIds.length === 0) return [];
  const rows = await db
    .select()
    .from(trainingFeedbacks)
    .where(
      and(
        eq(trainingFeedbacks.athleteId, athleteId),
        inArray(trainingFeedbacks.assignmentId, [...assignmentIds]),
      ),
    );
  if (rows.length === 0) return [];
  const results = await db
    .select()
    .from(trainingItemResults)
    .where(
      inArray(
        trainingItemResults.feedbackId,
        rows.map((row) => row.id),
      ),
    )
    .orderBy(asc(trainingItemResults.itemId), asc(trainingItemResults.setNumber));
  return rows.map((feedback) => ({
    feedback,
    results: results.filter((result) => result.feedbackId === feedback.id),
  }));
}
