import { and, asc, eq, inArray, isNotNull, isNull } from 'drizzle-orm';
import {
  athleteRecordHighlights,
  athletes,
  competitionResults,
  disciplines,
  eventParticipations,
  events,
  personalMarks,
  trainingAssignments,
  trainingFeedbacks,
  trainingItemResults,
  trainingItems,
  trainingMarkReviews,
  trainings,
} from '../../db/schema/index.js';
import type { DbExecutor, DbTransaction } from '../auth/auth.repository.js';

// The three sources of an athlete's marks (M7-D23), read through joins and never copied. Every
// query is scoped to one athlete: no query here puts two athletes' marks side by side (M7-D27).

const disciplineColumns = {
  disciplineId: disciplines.id,
  disciplineName: disciplines.name,
  measurement: disciplines.measurement,
  better: disciplines.better,
  kind: disciplines.kind,
  distanceM: disciplines.distanceM,
};

/**
 * Competition results with a mark, on events not cancelled. A row has a mark only with status
 * `ok` (CHECK `competition_results_mark_only_when_ok`).
 */
export function competitionMarkRows(db: DbExecutor, athleteId: string, disciplineId?: string) {
  return db
    .select({
      ...disciplineColumns,
      resultId: competitionResults.id,
      eventId: events.id,
      eventTitle: events.title,
      startsAt: events.startsAt,
      resultDate: competitionResults.resultDate,
      phase: competitionResults.phase,
      markText: competitionResults.markText,
      markValue: competitionResults.markValue,
      timing: competitionResults.timing,
      windMps: competitionResults.windMps,
      enteredAs: competitionResults.enteredAs,
    })
    .from(competitionResults)
    .innerJoin(eventParticipations, eq(eventParticipations.id, competitionResults.participationId))
    .innerJoin(events, eq(events.id, eventParticipations.eventId))
    .innerJoin(disciplines, eq(disciplines.id, competitionResults.disciplineId))
    .where(
      and(
        eq(eventParticipations.athleteId, athleteId),
        isNull(events.cancelledAt),
        isNotNull(competitionResults.markValue),
        disciplineId ? eq(competitionResults.disciplineId, disciplineId) : undefined,
      ),
    )
    .orderBy(asc(events.startsAt), asc(competitionResults.id));
}

export function personalMarkRows(db: DbExecutor, athleteId: string, disciplineId?: string) {
  return db
    .select({
      ...disciplineColumns,
      id: personalMarks.id,
      date: personalMarks.date,
      context: personalMarks.context,
      markText: personalMarks.markText,
      markValue: personalMarks.markValue,
      timing: personalMarks.timing,
      windMps: personalMarks.windMps,
      competitionName: personalMarks.competitionName,
      level: personalMarks.level,
      city: personalMarks.city,
      state: personalMarks.state,
      position: personalMarks.position,
      notes: personalMarks.notes,
      enteredAs: personalMarks.enteredAs,
    })
    .from(personalMarks)
    .innerJoin(disciplines, eq(disciplines.id, personalMarks.disciplineId))
    .where(
      and(
        eq(personalMarks.athleteId, athleteId),
        disciplineId ? eq(personalMarks.disciplineId, disciplineId) : undefined,
      ),
    )
    .orderBy(asc(personalMarks.date), asc(personalMarks.id));
}

/**
 * Repetitions with a value of items linked to a discipline (M7-D20), each with its review if
 * there is one; whether the review still applies is `reviewedTrainingMark`'s call.
 */
export function trainingMarkRows(db: DbExecutor, athleteId: string, disciplineId?: string) {
  return (
    db
      .select({
        ...disciplineColumns,
        feedbackId: trainingItemResults.feedbackId,
        itemId: trainingItemResults.itemId,
        setNumber: trainingItemResults.setNumber,
        date: trainingAssignments.date,
        trainingTitle: trainings.title,
        resultText: trainingItemResults.resultText,
        resultValue: trainingItemResults.resultValue,
        reviewAction: trainingMarkReviews.action,
        originalValue: trainingMarkReviews.originalValue,
        correctedText: trainingMarkReviews.correctedText,
        correctedValue: trainingMarkReviews.correctedValue,
        reason: trainingMarkReviews.reason,
      })
      .from(trainingItemResults)
      .innerJoin(trainingFeedbacks, eq(trainingFeedbacks.id, trainingItemResults.feedbackId))
      .innerJoin(trainingAssignments, eq(trainingAssignments.id, trainingFeedbacks.assignmentId))
      .innerJoin(trainings, eq(trainings.id, trainingAssignments.trainingId))
      .innerJoin(trainingItems, eq(trainingItems.id, trainingItemResults.itemId))
      // An item without a link joins no discipline and never feeds records.
      .innerJoin(disciplines, eq(disciplines.id, trainingItems.disciplineId))
      .leftJoin(
        trainingMarkReviews,
        and(
          eq(trainingMarkReviews.feedbackId, trainingItemResults.feedbackId),
          eq(trainingMarkReviews.itemId, trainingItemResults.itemId),
          eq(trainingMarkReviews.setNumber, trainingItemResults.setNumber),
        ),
      )
      .where(
        and(
          eq(trainingFeedbacks.athleteId, athleteId),
          isNotNull(trainingItemResults.resultValue),
          disciplineId ? eq(trainingItems.disciplineId, disciplineId) : undefined,
        ),
      )
      .orderBy(
        asc(trainingAssignments.date),
        asc(trainingItemResults.feedbackId),
        asc(trainingItems.position),
        asc(trainingItemResults.setNumber),
      )
  );
}

// Highlighted disciplines (M7-D26)

const highlightColumns = {
  id: disciplines.id,
  name: disciplines.name,
  measurement: disciplines.measurement,
};

/** What the athlete chose, in order, inactive disciplines included. */
export function chosenHighlights(db: DbExecutor, athleteId: string) {
  return db
    .select({ ...highlightColumns, active: disciplines.active })
    .from(athleteRecordHighlights)
    .innerJoin(disciplines, eq(disciplines.id, athleteRecordHighlights.disciplineId))
    .where(eq(athleteRecordHighlights.athleteId, athleteId))
    .orderBy(asc(athleteRecordHighlights.position), asc(disciplines.id));
}

export function disciplinesByCode(db: DbExecutor, codes: readonly string[]) {
  return db
    .select({ ...highlightColumns, code: disciplines.code, active: disciplines.active })
    .from(disciplines)
    .where(inArray(disciplines.code, [...codes]));
}

/**
 * The athlete's row, locked so two replacements of the highlights run in turn. `NO KEY UPDATE`
 * leaves the inserts that reference the athlete free.
 */
export async function lockHighlightOwner(tx: DbTransaction, athleteId: string): Promise<void> {
  await tx
    .select({ id: athletes.id })
    .from(athletes)
    .where(eq(athletes.id, athleteId))
    .for('no key update');
}

/** The disciplines, locked `FOR SHARE`, so a deactivation in flight is waited for. */
export function lockHighlightDisciplines(tx: DbTransaction, ids: readonly string[]) {
  return tx
    .select({ id: disciplines.id, active: disciplines.active })
    .from(disciplines)
    .where(inArray(disciplines.id, [...ids]))
    .orderBy(asc(disciplines.id))
    .for('share');
}

export async function replaceHighlights(
  tx: DbTransaction,
  athleteId: string,
  disciplineIds: readonly string[],
): Promise<void> {
  await tx.delete(athleteRecordHighlights).where(eq(athleteRecordHighlights.athleteId, athleteId));
  if (disciplineIds.length === 0) return;
  await tx.insert(athleteRecordHighlights).values(
    disciplineIds.map((disciplineId, index) => ({
      athleteId,
      disciplineId,
      position: index + 1,
    })),
  );
}
