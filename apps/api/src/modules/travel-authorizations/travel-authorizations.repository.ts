import { and, asc, count, desc, eq, isNull, sql, type SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import {
  athletes,
  eventParticipations,
  events,
  files,
  people,
  travelAuthorizations,
  users,
} from '../../db/schema/index.js';
import type { DbExecutor, DbTransaction } from '../auth/auth.repository.js';

export type TravelAuthorizationRow = typeof travelAuthorizations.$inferSelect;

export async function findAuthorization(
  db: DbExecutor,
  id: string,
): Promise<TravelAuthorizationRow | undefined> {
  const [row] = await db.select().from(travelAuthorizations).where(eq(travelAuthorizations.id, id));
  return row;
}

/**
 * The version, locked `FOR UPDATE` until the transaction ends: a review takes it after the event
 * and the participation, so two reviews of one version run in turn and the second sees the first.
 */
export async function lockAuthorization(
  tx: DbTransaction,
  id: string,
): Promise<TravelAuthorizationRow | undefined> {
  const [row] = await tx
    .select()
    .from(travelAuthorizations)
    .where(eq(travelAuthorizations.id, id))
    .for('update');
  return row;
}

/** The latest version of the participation; absent when none was sent. */
export async function latestAuthorization(
  db: DbExecutor,
  participationId: string,
): Promise<TravelAuthorizationRow | undefined> {
  const [row] = await db
    .select()
    .from(travelAuthorizations)
    .where(eq(travelAuthorizations.participationId, participationId))
    .orderBy(desc(travelAuthorizations.version))
    .limit(1);
  return row;
}

export async function insertAuthorization(
  tx: DbTransaction,
  values: typeof travelAuthorizations.$inferInsert,
): Promise<TravelAuthorizationRow> {
  const [row] = await tx.insert(travelAuthorizations).values(values).returning();
  if (!row) throw new Error('travel_authorizations insert returned nothing');
  return row;
}

export async function updateReview(
  tx: DbTransaction,
  id: string,
  values: Pick<TravelAuthorizationRow, 'status' | 'reviewedBy' | 'reviewedAt' | 'reviewNote'>,
): Promise<TravelAuthorizationRow> {
  const [row] = await tx
    .update(travelAuthorizations)
    .set(values)
    .where(eq(travelAuthorizations.id, id))
    .returning();
  if (!row) throw new Error('travel_authorizations update returned nothing');
  return row;
}

const uploaderUser = alias(users, 'uploader_user');
const uploaderPerson = alias(people, 'uploader_person');
const reviewerUser = alias(users, 'reviewer_user');
const reviewerPerson = alias(people, 'reviewer_person');
const athletePerson = alias(people, 'athlete_person');

const versionColumns = {
  id: travelAuthorizations.id,
  participationId: travelAuthorizations.participationId,
  version: travelAuthorizations.version,
  status: travelAuthorizations.status,
  originalName: files.originalName,
  mimeType: files.mimeType,
  sizeBytes: files.sizeBytes,
  uploadedAt: travelAuthorizations.uploadedAt,
  uploaderName: uploaderPerson.fullName,
  reviewedAt: travelAuthorizations.reviewedAt,
  reviewerName: reviewerPerson.fullName,
  reviewNote: travelAuthorizations.reviewNote,
};

export interface VersionRow {
  id: string;
  participationId: string;
  version: number;
  status: TravelAuthorizationRow['status'];
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  uploadedAt: Date;
  uploaderName: string;
  reviewedAt: Date | null;
  reviewerName: string | null;
  reviewNote: string | null;
}

/** Versions with their file and the names of who sent and who reviewed them, newest first. */
async function versionsWhere(db: DbExecutor, where: SQL | undefined): Promise<VersionRow[]> {
  return db
    .select(versionColumns)
    .from(travelAuthorizations)
    .innerJoin(files, eq(files.id, travelAuthorizations.fileId))
    .innerJoin(uploaderUser, eq(uploaderUser.id, travelAuthorizations.uploadedBy))
    .innerJoin(uploaderPerson, eq(uploaderPerson.id, uploaderUser.personId))
    .leftJoin(reviewerUser, eq(reviewerUser.id, travelAuthorizations.reviewedBy))
    .leftJoin(reviewerPerson, eq(reviewerPerson.id, reviewerUser.personId))
    .where(where)
    .orderBy(desc(travelAuthorizations.version));
}

export async function versionsOf(db: DbExecutor, participationId: string): Promise<VersionRow[]> {
  return versionsWhere(db, eq(travelAuthorizations.participationId, participationId));
}

export async function versionById(db: DbExecutor, id: string): Promise<VersionRow | undefined> {
  const [row] = await versionsWhere(db, eq(travelAuthorizations.id, id));
  return row;
}

export interface QueueRow extends VersionRow {
  eventId: string;
  eventTitle: string;
  eventStartsAt: Date;
  eventEndsAt: Date;
  athleteId: string;
  athleteName: string;
}

/**
 * Every participation's latest version when it is pending, on events not cancelled, without
 * deleted people (M6-D25), oldest upload first.
 */
export async function pendingQueue(db: DbExecutor): Promise<QueueRow[]> {
  return db
    .select({
      ...versionColumns,
      eventId: events.id,
      eventTitle: events.title,
      eventStartsAt: events.startsAt,
      eventEndsAt: events.endsAt,
      athleteId: athletes.id,
      athleteName: athletePerson.fullName,
    })
    .from(travelAuthorizations)
    .innerJoin(files, eq(files.id, travelAuthorizations.fileId))
    .innerJoin(uploaderUser, eq(uploaderUser.id, travelAuthorizations.uploadedBy))
    .innerJoin(uploaderPerson, eq(uploaderPerson.id, uploaderUser.personId))
    .leftJoin(reviewerUser, eq(reviewerUser.id, travelAuthorizations.reviewedBy))
    .leftJoin(reviewerPerson, eq(reviewerPerson.id, reviewerUser.personId))
    .innerJoin(
      eventParticipations,
      eq(eventParticipations.id, travelAuthorizations.participationId),
    )
    .innerJoin(events, eq(events.id, eventParticipations.eventId))
    .innerJoin(athletes, eq(athletes.id, eventParticipations.athleteId))
    .innerJoin(athletePerson, eq(athletePerson.id, athletes.personId))
    .where(pendingCondition())
    .orderBy(asc(travelAuthorizations.uploadedAt), asc(travelAuthorizations.id));
}

/**
 * How many rows `pendingQueue` lists, counted in SQL: the notices of management only need the
 * number, not the queue.
 */
export async function countPendingQueue(db: DbExecutor): Promise<number> {
  const [row] = await db
    .select({ total: count() })
    .from(travelAuthorizations)
    .innerJoin(
      eventParticipations,
      eq(eventParticipations.id, travelAuthorizations.participationId),
    )
    .innerJoin(events, eq(events.id, eventParticipations.eventId))
    .innerJoin(athletes, eq(athletes.id, eventParticipations.athleteId))
    .innerJoin(athletePerson, eq(athletePerson.id, athletes.personId))
    .where(pendingCondition());
  return row?.total ?? 0;
}

/** The queue rule, shared by the list and its count (M6-D25: deleted people stay out). */
function pendingCondition(): SQL {
  const latest = sql`${travelAuthorizations.version} = (
    select max(later.version) from ${travelAuthorizations} later
    where later.participation_id = ${travelAuthorizations.participationId}
  )`;
  return and(
    eq(travelAuthorizations.status, 'pending'),
    latest,
    isNull(events.cancelledAt),
    isNull(athletePerson.deletedAt),
  )!;
}
