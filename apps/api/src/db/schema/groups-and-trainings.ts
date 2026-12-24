import { sql } from 'drizzle-orm';
import {
  type AnyPgColumn,
  boolean,
  check,
  date,
  index,
  integer,
  numeric,
  pgTable,
  primaryKey,
  smallint,
  text,
  time,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { athletes } from './athletes.js';
import { categories, disciplines, locations, modalities, technicalLevels } from './catalogs.js';
import { blockKindEnum, measurementEnum, moodEnum, trainingModeEnum } from './enums.js';
import { files } from './files.js';
import { users } from './users.js';

/** Coach profile. Created with the `coach` role and kept when the role is removed (history). */
export const coaches = pgTable('coaches', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id')
    .notNull()
    .unique()
    .references(() => users.id),
  cref: varchar('cref'),
  bio: text('bio'),
});

/** A roster managed by coaches. Recommendations are hints and never restrict membership. */
export const groups = pgTable('groups', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: varchar('name').notNull(),
  color: varchar('color'),
  recommendedLevelId: uuid('recommended_level_id').references(() => technicalLevels.id),
  recommendedCategoryId: uuid('recommended_category_id').references(() => categories.id),
  active: boolean('active').notNull().default(true),
  createdBy: uuid('created_by').references(() => users.id),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const groupRecommendedModalities = pgTable(
  'group_recommended_modalities',
  {
    groupId: uuid('group_id')
      .notNull()
      .references(() => groups.id),
    modalityId: uuid('modality_id')
      .notNull()
      .references(() => modalities.id),
  },
  (table) => [primaryKey({ columns: [table.groupId, table.modalityId] })],
);

/** Roster history: `left_at` null = current member; re-adding opens a new row. */
export const groupMembers = pgTable(
  'group_members',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    groupId: uuid('group_id')
      .notNull()
      .references(() => groups.id),
    athleteId: uuid('athlete_id')
      .notNull()
      .references(() => athletes.id),
    joinedAt: date('joined_at').notNull(),
    leftAt: date('left_at'),
    addedBy: uuid('added_by').references(() => users.id),
  },
  (table) => [
    uniqueIndex('group_members_open_unique')
      .on(table.groupId, table.athleteId)
      .where(sql`${table.leftAt} is null`),
    index('group_members_open_athlete_idx')
      .on(table.athleteId)
      .where(sql`${table.leftAt} is null`),
    check(
      'group_members_left_after_joined',
      sql`${table.leftAt} is null or ${table.leftAt} > ${table.joinedAt}`,
    ),
  ],
);

export const groupCoaches = pgTable(
  'group_coaches',
  {
    groupId: uuid('group_id')
      .notNull()
      .references(() => groups.id),
    coachId: uuid('coach_id')
      .notNull()
      .references(() => coaches.id),
  },
  (table) => [primaryKey({ columns: [table.groupId, table.coachId] })],
);

/** Content only. Who and when lives in `training_assignments`. */
export const trainings = pgTable('trainings', {
  id: uuid('id').primaryKey().defaultRandom(),
  /** The owner. */
  coachId: uuid('coach_id')
    .notNull()
    .references(() => coaches.id),
  title: varchar('title').notNull(),
  goal: text('goal'),
  mode: trainingModeEnum('mode').notNull(),
  pdfFileId: uuid('pdf_file_id').references(() => files.id),
  notes: text('notes'),
  /** Set when duplicated or customized for one athlete. */
  sourceTrainingId: uuid('source_training_id').references((): AnyPgColumn => trainings.id),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});

export const trainingBlocks = pgTable(
  'training_blocks',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    trainingId: uuid('training_id')
      .notNull()
      .references(() => trainings.id),
    kind: blockKindEnum('kind').notNull(),
    position: integer('position').notNull(),
  },
  (table) => [
    uniqueIndex('training_blocks_training_position_unique').on(table.trainingId, table.position),
  ],
);

export const trainingItems = pgTable(
  'training_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    blockId: uuid('block_id')
      .notNull()
      .references(() => trainingBlocks.id),
    position: integer('position').notNull(),
    exercise: varchar('exercise').notNull(),
    sets: integer('sets'),
    reps: varchar('reps'),
    distance: varchar('distance'),
    /** Target time or intensity, e.g. 32". */
    target: varchar('target'),
    rest: varchar('rest'),
    notes: text('notes'),
    /** The athlete records each repetition. */
    recordsResult: boolean('records_result').notNull().default(false),
    /** What the recorded result measures; set exactly when `records_result` is true. */
    resultMeasurement: measurementEnum('result_measurement'),
    /**
     * The discipline the recorded repetitions count for (M7-D20). Not prescribed content: the
     * content lock does not cover it (M7-D21).
     */
    disciplineId: uuid('discipline_id').references(() => disciplines.id),
  },
  (table) => [
    uniqueIndex('training_items_block_position_unique').on(table.blockId, table.position),
    check(
      'training_items_result_measurement_check',
      sql`(${table.recordsResult} and ${table.resultMeasurement} is not null
        and ${table.resultMeasurement} in ('time', 'distance', 'height'))
        or (not ${table.recordsResult} and ${table.resultMeasurement} is null)`,
    ),
    check(
      'training_items_discipline_needs_recorded_result',
      sql`${table.disciplineId} is null or ${table.recordsResult}`,
    ),
  ],
);

/** One training, one target (a group or one athlete), one date. */
export const trainingAssignments = pgTable(
  'training_assignments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    trainingId: uuid('training_id')
      .notNull()
      .references(() => trainings.id),
    groupId: uuid('group_id').references(() => groups.id),
    athleteId: uuid('athlete_id').references(() => athletes.id),
    date: date('date').notNull(),
    startTime: time('start_time'),
    endTime: time('end_time'),
    locationId: uuid('location_id').references(() => locations.id),
    createdBy: uuid('created_by').references(() => users.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('training_assignments_date_idx').on(table.date),
    check(
      'training_assignments_one_target',
      sql`(${table.groupId} is null) <> (${table.athleteId} is null)`,
    ),
    check(
      'training_assignments_end_after_start',
      sql`${table.startTime} is null or ${table.endTime} is null or ${table.endTime} > ${table.startTime}`,
    ),
  ],
);

/** Removes one athlete from a group assignment (used by "customize for athlete"). */
export const trainingAssignmentExclusions = pgTable(
  'training_assignment_exclusions',
  {
    assignmentId: uuid('assignment_id')
      .notNull()
      .references(() => trainingAssignments.id),
    athleteId: uuid('athlete_id')
      .notNull()
      .references(() => athletes.id),
    reason: varchar('reason'),
  },
  (table) => [primaryKey({ columns: [table.assignmentId, table.athleteId] })],
);

export const trainingFeedbacks = pgTable(
  'training_feedbacks',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    assignmentId: uuid('assignment_id')
      .notNull()
      .references(() => trainingAssignments.id),
    athleteId: uuid('athlete_id')
      .notNull()
      .references(() => athletes.id),
    completed: boolean('completed').notNull(),
    /** Rate of perceived exertion, 1 to 10. */
    rpe: smallint('rpe'),
    mood: moodEnum('mood'),
    hasPain: boolean('has_pain'),
    /** Health-adjacent: never logged. */
    painLocation: varchar('pain_location'),
    /** Health-adjacent: never logged. */
    comment: text('comment'),
    /** The athlete or a guardian: the last writer. */
    submittedBy: uuid('submitted_by').references(() => users.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    // Leads with assignment_id, so it also serves "feedback by assignment".
    uniqueIndex('training_feedbacks_assignment_athlete_unique').on(
      table.assignmentId,
      table.athleteId,
    ),
    // One athlete's answers in the order they were sent: the conversation's timeline (DEV-351).
    index('training_feedbacks_athlete_created_idx').on(table.athleteId, table.createdAt, table.id),
    check(
      'training_feedbacks_rpe_range',
      sql`${table.rpe} is null or ${table.rpe} between 1 and 10`,
    ),
    check(
      'training_feedbacks_pain_location_needs_pain',
      sql`${table.painLocation} is null or ${table.hasPain} is true`,
    ),
  ],
);

export const trainingItemResults = pgTable(
  'training_item_results',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    feedbackId: uuid('feedback_id')
      .notNull()
      .references(() => trainingFeedbacks.id),
    itemId: uuid('item_id')
      .notNull()
      .references(() => trainingItems.id),
    /** Repetition 1 of 6, 2 of 6, and so on. */
    setNumber: integer('set_number').notNull(),
    /** As typed, e.g. 31"8. */
    resultText: varchar('result_text'),
    /** Normalized: ms for time, mm for distance and height. */
    resultValue: numeric('result_value'),
    notes: text('notes'),
  },
  (table) => [
    uniqueIndex('training_item_results_feedback_item_set_unique').on(
      table.feedbackId,
      table.itemId,
      table.setNumber,
    ),
  ],
);

/**
 * The thread under one answer (M5-D12, DEV-172). `edited_at` marks an edited comment; `deleted_at`
 * and `deleted_by` a soft-deleted one, whose `body` is blanked. Every edit and delete writes the
 * previous text to `audit_logs` in the same transaction.
 */
export const trainingFeedbackComments = pgTable(
  'training_feedback_comments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    feedbackId: uuid('feedback_id')
      .notNull()
      .references(() => trainingFeedbacks.id),
    authorUserId: uuid('author_user_id')
      .notNull()
      .references(() => users.id),
    body: text('body').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    /** Null until the author changes the body. */
    editedAt: timestamp('edited_at', { withTimezone: true }),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
    deletedBy: uuid('deleted_by').references(() => users.id),
  },
  (table) => [
    index('training_feedback_comments_feedback_idx').on(table.feedbackId, table.createdAt),
    check('training_feedback_comments_body_length', sql`char_length(${table.body}) <= 2000`),
  ],
);

/**
 * "Seen" marker: the assignment a user has opened, for one athlete it reaches (badge on Treinos).
 * Per athlete, so a guardian of two siblings in one group keeps "Novo" on the other (DEV-324).
 */
export const trainingViews = pgTable(
  'training_views',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    assignmentId: uuid('assignment_id')
      .notNull()
      .references(() => trainingAssignments.id),
    athleteId: uuid('athlete_id')
      .notNull()
      .references(() => athletes.id),
    seenAt: timestamp('seen_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.assignmentId, table.athleteId] })],
);

/** "Seen" marker: how far a user has read the comment thread of one answer. */
export const feedbackCommentReads = pgTable(
  'feedback_comment_reads',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    feedbackId: uuid('feedback_id')
      .notNull()
      .references(() => trainingFeedbacks.id),
    lastReadAt: timestamp('last_read_at', { withTimezone: true }).notNull(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.feedbackId] })],
);
