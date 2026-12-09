import { and, asc, eq, getTableColumns, inArray, isNull } from 'drizzle-orm';
import {
  athletes,
  categories,
  competitionResults,
  disciplines,
  eventParticipations,
  events,
  people,
} from '../../db/schema/index.js';
import type { DbExecutor, DbTransaction } from '../auth/auth.repository.js';

export type ResultRow = typeof competitionResults.$inferSelect;
export type NewResultRow = typeof competitionResults.$inferInsert;

export async function findResult(db: DbExecutor, id: string): Promise<ResultRow | undefined> {
  const [row] = await db.select().from(competitionResults).where(eq(competitionResults.id, id));
  return row;
}

/**
 * The result, locked `FOR UPDATE` after its event and participation, so the audit's "before" and
 * the author check read the row as the change finds it.
 */
export async function lockResult(tx: DbTransaction, id: string): Promise<ResultRow | undefined> {
  const [row] = await tx
    .select()
    .from(competitionResults)
    .where(eq(competitionResults.id, id))
    .for('update');
  return row;
}

/**
 * The discipline, locked `FOR SHARE` (last of the locks), so a change of its measurement or a
 * deactivation in flight is waited for before the mark is read.
 */
export async function lockResultDiscipline(tx: DbTransaction, id: string) {
  const [row] = await tx
    .select({
      active: disciplines.active,
      measurement: disciplines.measurement,
      windMeasured: disciplines.windMeasured,
    })
    .from(disciplines)
    .where(eq(disciplines.id, id))
    .for('share');
  return row;
}

export async function categoryExists(db: DbExecutor, id: string): Promise<boolean> {
  const [row] = await db
    .select({ id: categories.id })
    .from(categories)
    .where(eq(categories.id, id));
  return row !== undefined;
}

/** Undefined when the participation already has a row of this discipline and phase. */
export async function insertResult(
  tx: DbTransaction,
  values: NewResultRow,
): Promise<ResultRow | undefined> {
  const [row] = await tx
    .insert(competitionResults)
    .values(values)
    .onConflictDoNothing({
      target: [
        competitionResults.participationId,
        competitionResults.disciplineId,
        competitionResults.phase,
      ],
    })
    .returning();
  return row;
}

export async function updateResult(
  tx: DbTransaction,
  id: string,
  values: Partial<NewResultRow>,
): Promise<void> {
  await tx.update(competitionResults).set(values).where(eq(competitionResults.id, id));
}

export async function deleteResult(tx: DbTransaction, id: string): Promise<void> {
  await tx.delete(competitionResults).where(eq(competitionResults.id, id));
}

const viewQuery = (db: DbExecutor) =>
  db
    .select({
      ...getTableColumns(competitionResults),
      athleteId: eventParticipations.athleteId,
      athleteName: people.fullName,
      disciplineName: disciplines.name,
      measurement: disciplines.measurement,
      categoryName: categories.name,
      /** For the date of a result that has none of its own. */
      eventStartsAt: events.startsAt,
    })
    .from(competitionResults)
    .innerJoin(eventParticipations, eq(eventParticipations.id, competitionResults.participationId))
    .innerJoin(events, eq(events.id, eventParticipations.eventId))
    .innerJoin(athletes, eq(athletes.id, eventParticipations.athleteId))
    .innerJoin(people, eq(people.id, athletes.personId))
    .innerJoin(disciplines, eq(disciplines.id, competitionResults.disciplineId))
    .leftJoin(categories, eq(categories.id, competitionResults.categoryId));

export type ResultViewRow = Awaited<ReturnType<typeof viewQuery>>[number];

export async function resultViewRow(
  db: DbExecutor,
  id: string,
): Promise<ResultViewRow | undefined> {
  const [row] = await viewQuery(db).where(eq(competitionResults.id, id));
  return row;
}

/**
 * The event's results by athlete name, phase (in the order of a competition) and discipline, never
 * by mark or position (M7-D27); never a deleted person (M6-D25). With `athleteIds`, only theirs.
 */
export async function eventResultRows(
  db: DbExecutor,
  eventId: string,
  athleteIds?: readonly string[],
): Promise<ResultViewRow[]> {
  return viewQuery(db)
    .where(
      and(
        eq(eventParticipations.eventId, eventId),
        isNull(people.deletedAt),
        athleteIds === undefined
          ? undefined
          : inArray(eventParticipations.athleteId, [...athleteIds]),
      ),
    )
    .orderBy(
      asc(people.fullName),
      asc(eventParticipations.id),
      asc(competitionResults.phase),
      asc(disciplines.name),
      asc(competitionResults.id),
    );
}
