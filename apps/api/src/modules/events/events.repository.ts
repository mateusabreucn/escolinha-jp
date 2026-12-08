import { and, asc, count, desc, eq, gt, inArray, lt } from 'drizzle-orm';
import {
  athletes,
  attendanceSessions,
  categories,
  eventCategories,
  eventParticipations,
  events,
  eventViews,
  files,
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
 * The event, locked until the transaction ends. `FOR UPDATE` also makes a participation being
 * inserted (its foreign key takes `FOR KEY SHARE`) wait for this transaction, and the reverse, so
 * an access change, a cancel or a delete never races a convocation or a join.
 */
export async function lockEvent(tx: DbTransaction, id: string): Promise<EventRow | undefined> {
  const [row] = await tx.select().from(events).where(eq(events.id, id)).for('update');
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
