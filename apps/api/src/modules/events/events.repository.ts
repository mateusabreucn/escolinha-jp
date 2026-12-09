import {
  and,
  asc,
  count,
  desc,
  eq,
  getTableColumns,
  gt,
  inArray,
  isNull,
  lt,
  lte,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import {
  athleteDocuments,
  athletes,
  attendanceRecords,
  attendanceSessions,
  categories,
  competitionResults,
  disciplines,
  documentTypes,
  eventCategories,
  eventParticipations,
  events,
  eventViews,
  files,
  groupMembers,
  groups,
  participationDisciplines,
  people,
  travelAuthorizations,
} from '../../db/schema/index.js';
import type { DbExecutor, DbTransaction } from '../auth/auth.repository.js';
import { localDay, startOfLocalDay, type EventType } from '@escolinha/shared';

export type EventRow = typeof events.$inferSelect;

/**
 * An athlete whose person was not deleted: deleted people are left out of every event query, as
 * elsewhere (M6-D25). Use with `athletes` and `people` joined.
 */
const personKept = isNull(people.deletedAt);

/** `in (…)` over uuids for the raw queries; never called with an empty list. */
const idList = (ids: readonly string[]): SQL =>
  sql.join(
    ids.map((id) => sql`${id}`),
    sql`, `,
  );
export type NewEventRow = typeof events.$inferInsert;

/** Events that overlap `[from, to)`: they end after `from` and start before `to`. */
export async function listEventsBetween(
  db: DbExecutor,
  from: Date,
  to: Date,
  type: EventType | undefined,
): Promise<EventRow[]> {
  return db
    .select()
    .from(events)
    .where(
      and(
        gt(events.endsAt, from),
        lt(events.startsAt, to),
        type === undefined ? undefined : eq(events.type, type),
      ),
    )
    .orderBy(asc(events.startsAt), asc(events.title), asc(events.id));
}

export async function findEvent(db: DbExecutor, id: string): Promise<EventRow | undefined> {
  const [row] = await db.select().from(events).where(eq(events.id, id));
  return row;
}

/**
 * How a transaction locks an event row. Lock order, the same on every path so none can deadlock:
 * the event row first, then the participation rows, then a competition result being changed, then
 * the discipline rows.
 *
 * - `update`: the event's own writes (edit, cancel, delete, template). It waits for every
 *   participation write in flight on the event, and they wait for it.
 * - `no key update`: opening a roll call and adding an athlete to one (M7-D33). They run alone on
 *   the event: they freeze or extend who takes part, so no participation write runs beside them.
 * - `share`: participation writes (convocation, join, RSVP, disciplines, removal). They run
 *   together on one event but never beside an edit, a cancel or a delete, so the `access` and
 *   `cancelledAt` they read stay true until they commit. Roll call marks and removals take it
 *   too, then the session row, so `countsForAttendance` and `cancelledAt` hold for them.
 */
export type EventLock = 'update' | 'no key update' | 'share';

/** The event, locked until the transaction ends (see `EventLock`). */
export async function lockEvent(
  tx: DbTransaction,
  id: string,
  strength: EventLock = 'update',
): Promise<EventRow | undefined> {
  const [row] = await tx.select().from(events).where(eq(events.id, id)).for(strength);
  return row;
}

export async function insertEvent(tx: DbTransaction, values: NewEventRow): Promise<EventRow> {
  const [row] = await tx.insert(events).values(values).returning();
  if (!row) throw new Error('events insert returned nothing');
  return row;
}

/**
 * `values` may be empty (an edit of the categories alone). `updatedAt` is set here because Drizzle
 * refuses an empty `set`, even for a column with `$onUpdate`.
 */
export async function updateEvent(
  tx: DbTransaction,
  id: string,
  values: Partial<NewEventRow>,
): Promise<EventRow> {
  const [row] = await tx
    .update(events)
    .set({ ...values, updatedAt: new Date() })
    .where(eq(events.id, id))
    .returning();
  if (!row) throw new Error('events update returned nothing');
  return row;
}

export async function categoryIdsOf(db: DbExecutor, eventId: string): Promise<string[]> {
  const rows = await db
    .select({ id: eventCategories.categoryId })
    .from(eventCategories)
    .where(eq(eventCategories.eventId, eventId))
    .orderBy(asc(eventCategories.categoryId));
  return rows.map((row) => row.id);
}

/** Of `ids`, the ones that name an existing category. */
export async function existingCategoryIds(db: DbExecutor, ids: readonly string[]) {
  if (ids.length === 0) return new Set<string>();
  const rows = await db
    .select({ id: categories.id })
    .from(categories)
    .where(inArray(categories.id, [...ids]));
  return new Set(rows.map((row) => row.id));
}

export async function replaceEventCategories(
  tx: DbTransaction,
  eventId: string,
  ids: readonly string[],
): Promise<void> {
  await tx.delete(eventCategories).where(eq(eventCategories.eventId, eventId));
  if (ids.length > 0) {
    await tx.insert(eventCategories).values(ids.map((categoryId) => ({ eventId, categoryId })));
  }
}

/** Participations of any RSVP, per event, without deleted people. Events without any are absent. */
export async function participantCounts(
  db: DbExecutor,
  eventIds: readonly string[],
): Promise<Map<string, number>> {
  if (eventIds.length === 0) return new Map();
  const rows = await db
    .select({ eventId: eventParticipations.eventId, total: count() })
    .from(eventParticipations)
    .innerJoin(athletes, eq(athletes.id, eventParticipations.athleteId))
    .innerJoin(people, eq(people.id, athletes.personId))
    .where(and(inArray(eventParticipations.eventId, [...eventIds]), personKept))
    .groupBy(eventParticipations.eventId);
  return new Map(rows.map((row) => [row.eventId, row.total]));
}

export interface OwnParticipationRow {
  id: string;
  eventId: string;
  athleteId: string;
  origin: (typeof eventParticipations.$inferSelect)['origin'];
  rsvp: (typeof eventParticipations.$inferSelect)['rsvp'];
}

/**
 * The participations of `athleteIds` (the athletes an actor acts for) in `eventIds`, without
 * deleted people: such a participation gives no access to an exclusive event.
 */
export async function participationsOf(
  db: DbExecutor,
  eventIds: readonly string[],
  athleteIds: readonly string[],
): Promise<OwnParticipationRow[]> {
  if (eventIds.length === 0 || athleteIds.length === 0) return [];
  return db
    .select({
      id: eventParticipations.id,
      eventId: eventParticipations.eventId,
      athleteId: eventParticipations.athleteId,
      origin: eventParticipations.origin,
      rsvp: eventParticipations.rsvp,
    })
    .from(eventParticipations)
    .innerJoin(athletes, eq(athletes.id, eventParticipations.athleteId))
    .innerJoin(people, eq(people.id, athletes.personId))
    .where(
      and(
        inArray(eventParticipations.eventId, [...eventIds]),
        inArray(eventParticipations.athleteId, [...athleteIds]),
        personKept,
      ),
    );
}

export interface FamilyAthleteRow {
  id: string;
  name: string;
  status: (typeof athletes.$inferSelect)['status'];
  birthDate: string | null;
}

/** Name, status and birth date of the athletes an actor acts for, by name; never a deleted one. */
export async function familyAthletes(
  db: DbExecutor,
  athleteIds: readonly string[],
): Promise<FamilyAthleteRow[]> {
  if (athleteIds.length === 0) return [];
  return db
    .select({
      id: athletes.id,
      name: people.fullName,
      status: athletes.status,
      birthDate: people.birthDate,
    })
    .from(athletes)
    .innerJoin(people, eq(people.id, athletes.personId))
    .where(and(inArray(athletes.id, [...athleteIds]), personKept))
    .orderBy(asc(people.fullName), asc(athletes.id));
}

/** The latest travel authorization status per participation; absent when none was sent. */
export async function latestAuthorizationStatuses(
  db: DbExecutor,
  participationIds: readonly string[],
): Promise<Map<string, (typeof travelAuthorizations.$inferSelect)['status']>> {
  if (participationIds.length === 0) return new Map();
  const rows = await db
    .selectDistinctOn([travelAuthorizations.participationId], {
      participationId: travelAuthorizations.participationId,
      status: travelAuthorizations.status,
    })
    .from(travelAuthorizations)
    .where(inArray(travelAuthorizations.participationId, [...participationIds]))
    .orderBy(travelAuthorizations.participationId, desc(travelAuthorizations.version));
  return new Map(rows.map((row) => [row.participationId, row.status]));
}

/**
 * Per event, the participations whose latest authorization has `status`, on events not cancelled,
 * without deleted people. Events without any are absent.
 */
export async function latestAuthorizationCounts(
  db: DbExecutor,
  eventIds: readonly string[],
  status: (typeof travelAuthorizations.$inferSelect)['status'],
): Promise<Map<string, number>> {
  if (eventIds.length === 0) return new Map();
  const rows = await db.execute<{ eventId: string; total: number }>(sql`
    select ${eventParticipations.eventId} as "eventId", count(*)::int as total
    from ${eventParticipations}
    join ${events} on ${events.id} = ${eventParticipations.eventId}
    join ${athletes} on ${athletes.id} = ${eventParticipations.athleteId}
    join ${people} on ${people.id} = ${athletes.personId}
    join lateral (
      select ${travelAuthorizations.status} as status from ${travelAuthorizations}
      where ${travelAuthorizations.participationId} = ${eventParticipations.id}
      order by ${travelAuthorizations.version} desc limit 1
    ) latest on true
    where ${eventParticipations.eventId} in (${idList(eventIds)})
      and ${events.cancelledAt} is null
      and ${people.deletedAt} is null
      and latest.status = ${status}
    group by ${eventParticipations.eventId}
  `);
  return new Map(rows.map((row) => [row.eventId, row.total]));
}

export async function hasParticipations(db: DbExecutor, eventId: string): Promise<boolean> {
  const [row] = await db
    .select({ id: eventParticipations.id })
    .from(eventParticipations)
    .where(eq(eventParticipations.eventId, eventId))
    .limit(1);
  return row !== undefined;
}

export async function hasAttendanceSessions(db: DbExecutor, eventId: string): Promise<boolean> {
  const [row] = await db
    .select({ id: attendanceSessions.id })
    .from(attendanceSessions)
    .where(eq(attendanceSessions.eventId, eventId))
    .limit(1);
  return row !== undefined;
}

/** The days of the event that have a roll call. */
export async function attendanceSessionDates(db: DbExecutor, eventId: string): Promise<string[]> {
  const rows = await db
    .select({ date: attendanceSessions.date })
    .from(attendanceSessions)
    .where(eq(attendanceSessions.eventId, eventId))
    .orderBy(asc(attendanceSessions.date));
  return rows.map((row) => row.date);
}

/**
 * The athletes with a record that is not removed in any roll call of the event and no
 * participation in it (M7-D4, D33: what an open event's roll call adds leaves none). Athletes whose
 * person was deleted are left out, as in every event query (M6-D25).
 */
export async function rollCallAthletesWithoutParticipation(
  db: DbExecutor,
  eventId: string,
): Promise<string[]> {
  const rows = await db
    .selectDistinct({ athleteId: attendanceRecords.athleteId })
    .from(attendanceRecords)
    .innerJoin(attendanceSessions, eq(attendanceSessions.id, attendanceRecords.sessionId))
    .innerJoin(athletes, eq(athletes.id, attendanceRecords.athleteId))
    .innerJoin(people, eq(people.id, athletes.personId))
    .leftJoin(
      eventParticipations,
      and(
        eq(eventParticipations.eventId, eventId),
        eq(eventParticipations.athleteId, attendanceRecords.athleteId),
      ),
    )
    .where(
      and(
        eq(attendanceSessions.eventId, eventId),
        isNull(attendanceRecords.removedAt),
        isNull(eventParticipations.id),
        personKept,
      ),
    );
  return rows.map((row) => row.athleteId);
}

/**
 * Deletes an event with what only describes it: its categories and seen markers. The caller has
 * checked, under the event's lock, that no participation or roll call session points to it. Its
 * template file stays stored, unreferenced.
 */
export async function deleteEvent(tx: DbTransaction, eventId: string): Promise<void> {
  await tx.delete(eventViews).where(eq(eventViews.eventId, eventId));
  await tx.delete(eventCategories).where(eq(eventCategories.eventId, eventId));
  await tx.delete(events).where(eq(events.id, eventId));
}

/** Of `eventIds`, the ones the user has opened (`event_views`, M7-D12). */
export async function seenEventIds(
  db: DbExecutor,
  userId: string,
  eventIds: readonly string[],
): Promise<Set<string>> {
  if (eventIds.length === 0) return new Set();
  const rows = await db
    .select({ eventId: eventViews.eventId })
    .from(eventViews)
    .where(and(eq(eventViews.userId, userId), inArray(eventViews.eventId, [...eventIds])));
  return new Set(rows.map((row) => row.eventId));
}

export interface ParticipationWithEventRow {
  id: string;
  athleteId: string;
  rsvp: (typeof eventParticipations.$inferSelect)['rsvp'];
  event: EventRow;
}

/**
 * The participations of `athleteIds` on events whose last Rio Verde day is not over at `now`, with
 * the event, by start: the only ones a notice can come from, so the read does not grow with the
 * years. An end at 00:00 closes the day before, which is why the test is `endsAt` after the start
 * of today. A cancelled event stays only if it starts by the end of today, since the "today" list
 * still shows it as cancelled; a later cancelled one can never produce a notice. The caller passes
 * only athletes from `familyAthletes`, which leaves deleted people out (M6-D25).
 */
export async function participationsWithEvents(
  db: DbExecutor,
  athleteIds: readonly string[],
  now: Date,
): Promise<ParticipationWithEventRow[]> {
  if (athleteIds.length === 0) return [];
  const todayStart = startOfLocalDay(localDay(now));
  // 26 hours after the start of today is always inside tomorrow in Rio Verde.
  const tomorrowStart = startOfLocalDay(localDay(new Date(todayStart.getTime() + 26 * 3_600_000)));
  return db
    .select({
      id: eventParticipations.id,
      athleteId: eventParticipations.athleteId,
      rsvp: eventParticipations.rsvp,
      event: getTableColumns(events),
    })
    .from(eventParticipations)
    .innerJoin(events, eq(events.id, eventParticipations.eventId))
    .where(
      and(
        inArray(eventParticipations.athleteId, [...athleteIds]),
        gt(events.endsAt, todayStart),
        or(isNull(events.cancelledAt), lt(events.startsAt, tomorrowStart)),
      ),
    )
    .orderBy(asc(events.startsAt), asc(events.title), asc(events.id));
}

/** Writes or refreshes the user's seen marker of the event (M7-D12). */
export async function markSeen(
  db: DbExecutor,
  userId: string,
  eventId: string,
  at: Date,
): Promise<void> {
  await db
    .insert(eventViews)
    .values({ userId, eventId, seenAt: at })
    .onConflictDoUpdate({ target: [eventViews.userId, eventViews.eventId], set: { seenAt: at } });
}

/** The stored name and upload time of a file, for display. */
export async function fileSummary(
  db: DbExecutor,
  fileId: string,
): Promise<{ name: string; uploadedAt: Date } | undefined> {
  const [row] = await db
    .select({ name: files.originalName, uploadedAt: files.createdAt })
    .from(files)
    .where(eq(files.id, fileId));
  return row;
}

// Participations (M7-D5, D6, D7, D9)

export type ParticipationRow = typeof eventParticipations.$inferSelect;

/** The participation; absent when the athlete's person was deleted (M6-D25). */
export async function findParticipation(
  db: DbExecutor,
  id: string,
): Promise<ParticipationRow | undefined> {
  const [row] = await db
    .select(getTableColumns(eventParticipations))
    .from(eventParticipations)
    .innerJoin(athletes, eq(athletes.id, eventParticipations.athleteId))
    .innerJoin(people, eq(people.id, athletes.personId))
    .where(and(eq(eventParticipations.id, id), personKept));
  return row;
}

/**
 * How a transaction locks a participation row, always after the event's lock (`EventLock`):
 *
 * - `update`: writes on the participation itself (RSVP, disciplines, removal).
 * - `share`: writes that hang on it (a travel authorization upload or review). They run together,
 *   but never beside a removal or an RSVP change, so the participation and its RSVP stay as read
 *   until they commit. A removal in flight is waited for and then seen as gone (404), never left
 *   to the foreign key (a 500).
 */
export type ParticipationLock = 'update' | 'share';

/**
 * The participation, locked until the transaction ends (see `ParticipationLock`). Absent when it
 * is gone or its athlete's person was deleted. Only the participation row is locked.
 */
export async function lockParticipation(
  tx: DbTransaction,
  id: string,
  strength: ParticipationLock = 'update',
): Promise<ParticipationRow | undefined> {
  const [row] = await tx
    .select(getTableColumns(eventParticipations))
    .from(eventParticipations)
    .innerJoin(athletes, eq(athletes.id, eventParticipations.athleteId))
    .innerJoin(people, eq(people.id, athletes.personId))
    .where(and(eq(eventParticipations.id, id), personKept))
    .for(strength, { of: eventParticipations });
  return row;
}

export async function findParticipationOf(
  db: DbExecutor,
  eventId: string,
  athleteId: string,
): Promise<ParticipationRow | undefined> {
  const [row] = await db
    .select()
    .from(eventParticipations)
    .where(
      and(eq(eventParticipations.eventId, eventId), eq(eventParticipations.athleteId, athleteId)),
    );
  return row;
}

export type NewParticipationRow = typeof eventParticipations.$inferInsert;

/**
 * Inserts the participations, skipping athletes already in the event (unique event and athlete).
 * Rows go in athlete id order, so two convocations of the same athletes take the unique index
 * entries in the same order and never deadlock. Returns the rows inserted by this call only.
 */
export async function insertParticipations(
  tx: DbTransaction,
  values: readonly NewParticipationRow[],
): Promise<ParticipationRow[]> {
  if (values.length === 0) return [];
  const sorted = [...values].sort((a, b) => (a.athleteId < b.athleteId ? -1 : 1));
  return tx
    .insert(eventParticipations)
    .values(sorted)
    .onConflictDoNothing({ target: [eventParticipations.eventId, eventParticipations.athleteId] })
    .returning();
}

export async function updateRsvp(
  tx: DbTransaction,
  id: string,
  values: Pick<ParticipationRow, 'rsvp' | 'rsvpBy' | 'rsvpAt'>,
): Promise<ParticipationRow> {
  const [row] = await tx
    .update(eventParticipations)
    .set(values)
    .where(eq(eventParticipations.id, id))
    .returning();
  if (!row) throw new Error('event_participations update returned nothing');
  return row;
}

/** Whether a result, a travel authorization or a roll call record not removed keeps it. */
export async function participationHasRecords(
  db: DbExecutor,
  participation: Pick<ParticipationRow, 'id' | 'eventId' | 'athleteId'>,
): Promise<boolean> {
  const [row] = await db.execute<{ found: boolean }>(sql`
    select
      exists (select 1 from ${competitionResults}
        where ${competitionResults.participationId} = ${participation.id})
      or exists (select 1 from ${travelAuthorizations}
        where ${travelAuthorizations.participationId} = ${participation.id})
      or exists (select 1 from ${attendanceRecords}
        join ${attendanceSessions} on ${attendanceSessions.id} = ${attendanceRecords.sessionId}
        where ${attendanceSessions.eventId} = ${participation.eventId}
          and ${attendanceRecords.athleteId} = ${participation.athleteId}
          and ${attendanceRecords.removedAt} is null) as found
  `);
  return row?.found === true;
}

/** Deletes a participation and its disciplines. The caller checked it has no other record. */
export async function deleteParticipation(tx: DbTransaction, id: string): Promise<void> {
  await tx.delete(participationDisciplines).where(eq(participationDisciplines.participationId, id));
  await tx.delete(eventParticipations).where(eq(eventParticipations.id, id));
}

export interface AthleteSummaryRow {
  id: string;
  name: string;
  status: (typeof athletes.$inferSelect)['status'];
  birthDate: string | null;
}

/** Name, status and birth date of the given athletes; unknown ids and deleted people are absent. */
export async function athleteSummaries(
  db: DbExecutor,
  ids: readonly string[],
): Promise<AthleteSummaryRow[]> {
  if (ids.length === 0) return [];
  return db
    .select({
      id: athletes.id,
      name: people.fullName,
      status: athletes.status,
      birthDate: people.birthDate,
    })
    .from(athletes)
    .innerJoin(people, eq(people.id, athletes.personId))
    .where(and(inArray(athletes.id, [...ids]), personKept));
}

/** Of `ids`, the ones that name an existing group. */
export async function existingGroupIds(db: DbExecutor, ids: readonly string[]) {
  if (ids.length === 0) return new Set<string>();
  const rows = await db
    .select({ id: groups.id })
    .from(groups)
    .where(inArray(groups.id, [...ids]));
  return new Set(rows.map((row) => row.id));
}

/** The athletes with a membership of one of `groupIds` open on `day` (M5-D9), never deleted. */
export async function groupMembersOn(
  db: DbExecutor,
  groupIds: readonly string[],
  day: string,
): Promise<string[]> {
  if (groupIds.length === 0) return [];
  const rows = await db
    .selectDistinct({ athleteId: groupMembers.athleteId })
    .from(groupMembers)
    .innerJoin(athletes, eq(athletes.id, groupMembers.athleteId))
    .innerJoin(people, eq(people.id, athletes.personId))
    .where(
      and(
        inArray(groupMembers.groupId, [...groupIds]),
        lte(groupMembers.joinedAt, day),
        or(isNull(groupMembers.leftAt), gt(groupMembers.leftAt, day)),
        personKept,
      ),
    );
  return rows.map((row) => row.athleteId);
}

export interface ParticipantRow {
  participationId: string;
  athleteId: string;
  name: string;
  athleteStatus: (typeof athletes.$inferSelect)['status'];
  sex: (typeof people.$inferSelect)['sex'];
  birthDate: string | null;
  cbatNumber: string | null;
  cbatInscriptionValidUntil: string | null;
  origin: ParticipationRow['origin'];
  rsvp: ParticipationRow['rsvp'];
  rsvpAt: Date | null;
}

/** Every participation of the event with its athlete, by name; never a deleted person. */
export async function participantRows(db: DbExecutor, eventId: string): Promise<ParticipantRow[]> {
  return db
    .select({
      participationId: eventParticipations.id,
      athleteId: eventParticipations.athleteId,
      name: people.fullName,
      athleteStatus: athletes.status,
      sex: people.sex,
      birthDate: people.birthDate,
      cbatNumber: athletes.cbatNumber,
      cbatInscriptionValidUntil: athletes.cbatInscriptionValidUntil,
      origin: eventParticipations.origin,
      rsvp: eventParticipations.rsvp,
      rsvpAt: eventParticipations.rsvpAt,
    })
    .from(eventParticipations)
    .innerJoin(athletes, eq(athletes.id, eventParticipations.athleteId))
    .innerJoin(people, eq(people.id, athletes.personId))
    .where(and(eq(eventParticipations.eventId, eventId), personKept))
    .orderBy(asc(people.fullName), asc(eventParticipations.id));
}

export interface ParticipationDisciplineRow {
  participationId: string;
  id: string;
  name: string;
  kind: (typeof disciplines.$inferSelect)['kind'];
}

/** The disciplines of the participations, by name. */
export async function disciplinesOfParticipations(
  db: DbExecutor,
  participationIds: readonly string[],
): Promise<ParticipationDisciplineRow[]> {
  if (participationIds.length === 0) return [];
  return db
    .select({
      participationId: participationDisciplines.participationId,
      id: disciplines.id,
      name: disciplines.name,
      kind: disciplines.kind,
    })
    .from(participationDisciplines)
    .innerJoin(disciplines, eq(disciplines.id, participationDisciplines.disciplineId))
    .where(inArray(participationDisciplines.participationId, [...participationIds]))
    .orderBy(asc(disciplines.name), asc(disciplines.id));
}

/**
 * The given disciplines, locked `FOR SHARE` (after the event and the participation), so one being
 * deactivated at that moment is waited for and seen.
 */
export async function lockDisciplines(tx: DbTransaction, ids: readonly string[]) {
  if (ids.length === 0) return [];
  return tx
    .select({ id: disciplines.id, active: disciplines.active, kind: disciplines.kind })
    .from(disciplines)
    .where(inArray(disciplines.id, [...ids]))
    .orderBy(asc(disciplines.id))
    .for('share');
}

export async function replaceParticipationDisciplines(
  tx: DbTransaction,
  participationId: string,
  ids: readonly string[],
): Promise<void> {
  await tx
    .delete(participationDisciplines)
    .where(eq(participationDisciplines.participationId, participationId));
  if (ids.length > 0) {
    await tx
      .insert(participationDisciplines)
      .values(ids.map((disciplineId) => ({ participationId, disciplineId })));
  }
}

export type CategoryRangeRow = Pick<
  typeof categories.$inferSelect,
  'id' | 'name' | 'code' | 'ageMin' | 'ageMax' | 'position' | 'active'
>;

/** The active categories with their ranges and codes, for the computed category (M7-D9). */
export async function activeCategoryRanges(db: DbExecutor): Promise<CategoryRangeRow[]> {
  return db
    .select({
      id: categories.id,
      name: categories.name,
      code: categories.code,
      ageMin: categories.ageMin,
      ageMax: categories.ageMax,
      position: categories.position,
      active: categories.active,
    })
    .from(categories)
    .where(eq(categories.active, true));
}

// The competition checklist (M7-D10)

export type ChecklistDocumentTypeRow = Pick<
  typeof documentTypes.$inferSelect,
  'id' | 'name' | 'requirement' | 'active' | 'minorsOnly'
>;

/** The active document types a competition asks for, by name. */
export async function competitionDocumentTypes(
  db: DbExecutor,
): Promise<ChecklistDocumentTypeRow[]> {
  return db
    .select({
      id: documentTypes.id,
      name: documentTypes.name,
      requirement: documentTypes.requirement,
      active: documentTypes.active,
      minorsOnly: documentTypes.minorsOnly,
    })
    .from(documentTypes)
    .where(and(eq(documentTypes.requirement, 'competition'), eq(documentTypes.active, true)))
    .orderBy(asc(documentTypes.name), asc(documentTypes.id));
}

export interface LatestDocumentRow {
  athleteId: string;
  documentTypeId: string;
  status: (typeof athleteDocuments.$inferSelect)['status'];
  expiresAt: string | null;
}

/** The latest version of each of `typeIds` per athlete; absent when none was sent. */
export async function latestDocuments(
  db: DbExecutor,
  athleteIds: readonly string[],
  typeIds: readonly string[],
): Promise<LatestDocumentRow[]> {
  if (athleteIds.length === 0 || typeIds.length === 0) return [];
  return db
    .selectDistinctOn([athleteDocuments.athleteId, athleteDocuments.documentTypeId], {
      athleteId: athleteDocuments.athleteId,
      documentTypeId: athleteDocuments.documentTypeId,
      status: athleteDocuments.status,
      expiresAt: athleteDocuments.expiresAt,
    })
    .from(athleteDocuments)
    .where(
      and(
        inArray(athleteDocuments.athleteId, [...athleteIds]),
        inArray(athleteDocuments.documentTypeId, [...typeIds]),
      ),
    )
    .orderBy(
      athleteDocuments.athleteId,
      athleteDocuments.documentTypeId,
      desc(athleteDocuments.version),
    );
}
