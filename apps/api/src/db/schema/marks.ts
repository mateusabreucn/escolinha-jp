import { sql } from 'drizzle-orm';
import {
  char,
  check,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { athletes } from './athletes.js';
import { categories, disciplines } from './catalogs.js';
import {
  competitionLevelEnum,
  markAuthorEnum,
  markContextEnum,
  qualificationKindEnum,
  resultPhaseEnum,
  resultStatusEnum,
  timingMethodEnum,
  trainingMarkReviewActionEnum,
} from './enums.js';
import { eventParticipations } from './events.js';
import { trainingFeedbacks, trainingItems } from './groups-and-trainings.js';
import { users } from './users.js';

/** Who typed a result or a manual mark: the family edits only its own rows (M7-D18, D19). */
const authorship = () => ({
  enteredAs: markAuthorEnum('entered_as').notNull(),
  createdBy: uuid('created_by')
    .notNull()
    .references(() => users.id),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedBy: uuid('updated_by').references(() => users.id),
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});

/**
 * One row per participation, discipline and phase, with the data of a CBAt result sheet (M7-D17).
 * The medal is derived, never stored.
 */
export const competitionResults = pgTable(
  'competition_results',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    participationId: uuid('participation_id')
      .notNull()
      .references(() => eventParticipations.id),
    disciplineId: uuid('discipline_id')
      .notNull()
      .references(() => disciplines.id),
    /** The category competed in, which may differ from the athlete's own. */
    categoryId: uuid('category_id').references(() => categories.id),
    phase: resultPhaseEnum('phase').notNull(),
    /**
     * The Rio Verde day the result happened, inside the event's days. Null means the event's first
     * day, so one-day events and rows from before the column behave as they did (DEV-255).
     */
    resultDate: date('result_date'),
    heatNumber: integer('heat_number'),
    lane: integer('lane'),
    bib: varchar('bib', { length: 10 }),
    position: integer('position'),
    status: resultStatusEnum('status').notNull().default('ok'),
    /** As typed, e.g. 2:14,35. */
    markText: varchar('mark_text'),
    /** Normalized: ms for time, mm for distance and height, points. */
    markValue: numeric('mark_value'),
    timing: timingMethodEnum('timing'),
    windMps: numeric('wind_mps', { precision: 3, scale: 1 }),
    dqRule: varchar('dq_rule', { length: 20 }),
    qualification: qualificationKindEnum('qualification'),
    /** Combined events. */
    points: integer('points'),
    /** Field attempts, validated by `resultAttemptsSchema`. */
    attempts: jsonb('attempts'),
    notes: varchar('notes', { length: 500 }),
    ...authorship(),
  },
  (table) => [
    unique('competition_results_participation_discipline_phase_unique').on(
      table.participationId,
      table.disciplineId,
      table.phase,
    ),
    index('competition_results_discipline_idx').on(table.disciplineId),
    check('competition_results_heat_number_range', sql`${table.heatNumber} between 1 and 99`),
    check('competition_results_lane_range', sql`${table.lane} between 1 and 20`),
    check('competition_results_position_range', sql`${table.position} between 1 and 999`),
    check('competition_results_mark_value_positive', sql`${table.markValue} > 0`),
    check(
      'competition_results_mark_pair',
      sql`(${table.markText} is null) = (${table.markValue} is null)`,
    ),
    check('competition_results_wind_range', sql`${table.windMps} between -9.9 and 9.9`),
    check(
      'competition_results_dq_rule_only_with_dq',
      sql`${table.dqRule} is null or ${table.status} = 'dq'`,
    ),
    check('competition_results_points_range', sql`${table.points} between 0 and 99999`),
    check(
      'competition_results_mark_only_when_ok',
      sql`${table.status} = 'ok' or ${table.markValue} is null`,
    ),
    check(
      'competition_results_ok_needs_mark_or_position',
      sql`${table.status} <> 'ok' or num_nonnulls(${table.markValue}, ${table.position}) > 0`,
    ),
  ],
);

/** A mark typed by hand: a PDF training or a competition outside the system (M7-D19). */
export const personalMarks = pgTable(
  'personal_marks',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    athleteId: uuid('athlete_id')
      .notNull()
      .references(() => athletes.id),
    disciplineId: uuid('discipline_id')
      .notNull()
      .references(() => disciplines.id),
    date: date('date').notNull(),
    context: markContextEnum('context').notNull(),
    markText: varchar('mark_text').notNull(),
    markValue: numeric('mark_value').notNull(),
    timing: timingMethodEnum('timing'),
    windMps: numeric('wind_mps', { precision: 3, scale: 1 }),
    /** Competition marks only, like `level`, `city`, `state` and `position`. */
    competitionName: varchar('competition_name'),
    level: competitionLevelEnum('level'),
    city: varchar('city'),
    state: char('state', { length: 2 }),
    position: integer('position'),
    notes: text('notes'),
    ...authorship(),
  },
  (table) => [
    index('personal_marks_athlete_discipline_idx').on(table.athleteId, table.disciplineId),
    check('personal_marks_mark_value_positive', sql`${table.markValue} > 0`),
    check('personal_marks_wind_range', sql`${table.windMps} between -9.9 and 9.9`),
    check('personal_marks_position_range', sql`${table.position} between 1 and 999`),
    check(
      'personal_marks_competition_name_by_context',
      sql`(${table.context} = 'competition') = (${table.competitionName} is not null)`,
    ),
    check(
      'personal_marks_competition_fields_only_for_competitions',
      sql`${table.context} = 'competition'
        or num_nonnulls(${table.level}, ${table.city}, ${table.state}, ${table.position}) = 0`,
    ),
  ],
);

/**
 * Staff exclude or correct one training repetition without rewriting the answer (M7-D22). Keyed by
 * the natural key, because replacing an answer re-inserts its result rows. It applies only while the
 * repetition's value still equals `original_value`.
 */
export const trainingMarkReviews = pgTable(
  'training_mark_reviews',
  {
    feedbackId: uuid('feedback_id')
      .notNull()
      .references(() => trainingFeedbacks.id),
    itemId: uuid('item_id')
      .notNull()
      .references(() => trainingItems.id),
    setNumber: integer('set_number').notNull(),
    action: trainingMarkReviewActionEnum('action').notNull(),
    /** The value the reviewer saw. */
    originalValue: numeric('original_value').notNull(),
    correctedText: varchar('corrected_text'),
    correctedValue: numeric('corrected_value'),
    reason: text('reason').notNull(),
    reviewedBy: uuid('reviewed_by')
      .notNull()
      .references(() => users.id),
    reviewedAt: timestamp('reviewed_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.feedbackId, table.itemId, table.setNumber] }),
    check(
      'training_mark_reviews_correction_by_action',
      sql`(${table.action} = 'correct') = (${table.correctedText} is not null)
        and (${table.action} = 'correct') = (${table.correctedValue} is not null)`,
    ),
  ],
);

/** The disciplines the athlete puts first on the profile (M7-D26). */
export const athleteRecordHighlights = pgTable(
  'athlete_record_highlights',
  {
    athleteId: uuid('athlete_id')
      .notNull()
      .references(() => athletes.id),
    disciplineId: uuid('discipline_id')
      .notNull()
      .references(() => disciplines.id),
    position: integer('position').notNull(),
  },
  (table) => [primaryKey({ columns: [table.athleteId, table.disciplineId] })],
);
