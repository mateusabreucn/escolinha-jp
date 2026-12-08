import { and, asc, count, desc, eq, gt, inArray, isNull, lt, lte, or, sql } from 'drizzle-orm';
import {
  athletes,
  attendanceRecords,
  attendanceSessions,
  categories,
  competitionResults,
  disciplines,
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
import type { EventType } from '@escolinha/shared';

export type EventRow = typeof events.$inferSelect;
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
 * the event row first, then the participation rows, then the discipline rows.
 *
 * - `update`: the event's own writes (edit, cancel, delete, template). It waits for every
 *   participation write in flight on the event, and they wait for it.
 * - `share`: participation writes (convocation, join, RSVP, disciplines, removal). They run
 *   together on one event but never beside an edit, a cancel or a delete, so the `access` and
 *   `cancelledAt` they read stay true until they commit.
 */
export type EventLock = 'update' | 'share';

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

/** Participations of any RSVP, per event. Events without any are absent. */
export async function participantCounts(
  db: DbExecutor,
  eventIds: readonly string[],
): Promise<Map<string, number>> {
  if (eventIds.length === 0) return new Map();
  const rows = await db
    .select({ eventId: eventParticipations.eventId, total: count() })
    .from(eventParticipations)
    .where(inArray(eventParticipations.eventId, [...eventIds]))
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

/** The participations of `athleteIds` (the athletes an actor acts for) in `eventIds`. */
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
    .where(
      and(
        inArray(eventParticipations.eventId, [...eventIds]),
        inArray(eventParticipations.athleteId, [...athleteIds]),
      ),
    );
}

export interface FamilyAthleteRow {
  id: string;
  name: string;
  status: (typeof athletes.$inferSelect)['status'];
  birthDate: string | null;
}

/** Name, status and birth date of the athletes an actor acts for, by name. */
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
    .where(inArray(athletes.id, [...athleteIds]))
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

export async function findParticipation(
  db: DbExecutor,
  id: string,
): Promise<ParticipationRow | undefined> {
  const [row] = await db.select().from(eventParticipations).where(eq(eventParticipations.id, id));
  return row;
}

/** The participation, locked until the transaction ends. Taken after the event's lock. */
export async function lockParticipation(
  tx: DbTransaction,
  id: string,
): Promise<ParticipationRow | undefined> {
  const [row] = await tx
    .select()
    .from(eventParticipations)
    .where(eq(eventParticipations.id, id))
    .for('update');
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

/** Name, status and birth date of the given athletes; unknown ids are absent. */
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
    .where(inArray(athletes.id, [...ids]));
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

/** The athletes with a membership of one of `groupIds` open on `day` (M5-D9). */
export async function groupMembersOn(
  db: DbExecutor,
  groupIds: readonly string[],
  day: string,
): Promise<string[]> {
  if (groupIds.length === 0) return [];
  const rows = await db
    .selectDistinct({ athleteId: groupMembers.athleteId })
    .from(groupMembers)
    .where(
      and(
        inArray(groupMembers.groupId, [...groupIds]),
        lte(groupMembers.joinedAt, day),
        or(isNull(groupMembers.leftAt), gt(groupMembers.leftAt, day)),
      ),
    );
  return rows.map((row) => row.athleteId);
}

export interface ParticipantRow {
  participationId: string;
  athleteId: string;
  name: string;
  athleteStatus: (typeof athletes.$inferSelect)['status'];
  birthDate: string | null;
  origin: ParticipationRow['origin'];
  rsvp: ParticipationRow['rsvp'];
  rsvpAt: Date | null;
}

/** Every participation of the event with its athlete, by name. */
export async function participantRows(db: DbExecutor, eventId: string): Promise<ParticipantRow[]> {
  return db
    .select({
      participationId: eventParticipations.id,
      athleteId: eventParticipations.athleteId,
      name: people.fullName,
      athleteStatus: athletes.status,
      birthDate: people.birthDate,
      origin: eventParticipations.origin,
      rsvp: eventParticipations.rsvp,
      rsvpAt: eventParticipations.rsvpAt,
    })
    .from(eventParticipations)
    .innerJoin(athletes, eq(athletes.id, eventParticipations.athleteId))
    .innerJoin(people, eq(people.id, athletes.personId))
    .where(eq(eventParticipations.eventId, eventId))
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
