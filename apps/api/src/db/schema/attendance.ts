import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  date,
  index,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { athletes } from './athletes.js';
import { attendanceStatusEnum, justificationStatusEnum } from './enums.js';
import { events } from './events.js';
import { files } from './files.js';
import { trainingAssignments } from './groups-and-trainings.js';
import { users } from './users.js';

/**
 * A roll call of one source: a scheduled training, at most one per assignment (M6-D1), or an event
 * day, at most one per event and date (M7-D33). A training or day without one counts for nobody.
 */
export const attendanceSessions = pgTable(
  'attendance_sessions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    assignmentId: uuid('assignment_id')
      .unique()
      .references(() => trainingAssignments.id),
    eventId: uuid('event_id').references(() => events.id),
    /**
     * Copied from the assignment, whose date is frozen once a session exists (M6-D24), or the
     * event's day (M7-D33).
     */
    date: date('date').notNull(),
    openedBy: uuid('opened_by')
      .notNull()
      .references(() => users.id),
    openedAt: timestamp('opened_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('attendance_sessions_date_idx').on(table.date),
    unique('attendance_sessions_event_date_unique').on(table.eventId, table.date),
    check(
      'attendance_sessions_one_source',
      sql`num_nonnulls(${table.assignmentId}, ${table.eventId}) = 1`,
    ),
  ],
);

/** One expected athlete of a session. The list is frozen when the roll call opens (M6-D5). */
export const attendanceRecords = pgTable(
  'attendance_records',
  {
    sessionId: uuid('session_id')
      .notNull()
      .references(() => attendanceSessions.id),
    athleteId: uuid('athlete_id')
      .notNull()
      .references(() => athletes.id),
    /** Null = not marked yet. The effective status is derived, never stored (M6-D15). */
    status: attendanceStatusEnum('status'),
    /** For example "Afastado". */
    note: text('note'),
    /** Time of the tap: the latest one wins (M6-D7). */
    markedAt: timestamp('marked_at', { withTimezone: true }),
    markedBy: uuid('marked_by').references(() => users.id),
    /** Added by hand after opening (M6-D9). */
    added: boolean('added').notNull().default(false),
    /** Soft removal: a removed record leaves every count and can be added back (M6-D9). */
    removedAt: timestamp('removed_at', { withTimezone: true }),
    removedBy: uuid('removed_by').references(() => users.id),
    removedReason: text('removed_reason'),
  },
  (table) => [
    primaryKey({ columns: [table.sessionId, table.athleteId] }),
    index('attendance_records_athlete_idx').on(table.athleteId),
    check(
      'attendance_records_marked_pair',
      sql`(${table.markedAt} is null) = (${table.markedBy} is null)`,
    ),
    check(
      'attendance_records_removal_complete',
      sql`num_nulls(${table.removedAt}, ${table.removedBy}, ${table.removedReason}) in (0, 3)`,
    ),
  ],
);

/** An excuse for one day or a period, accepted or refused by a coach or management (M6-D14). */
export const attendanceJustifications = pgTable(
  'attendance_justifications',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    athleteId: uuid('athlete_id')
      .notNull()
      .references(() => athletes.id),
    fromDate: date('from_date').notNull(),
    toDate: date('to_date').notNull(),
    /** Health tier: never logged. */
    reason: text('reason').notNull(),
    /** Health tier, for example a medical certificate. */
    fileId: uuid('file_id')
      .unique()
      .references(() => files.id),
    status: justificationStatusEnum('status').notNull().default('pending'),
    submittedBy: uuid('submitted_by')
      .notNull()
      .references(() => users.id),
    submittedAt: timestamp('submitted_at', { withTimezone: true }).notNull().defaultNow(),
    decidedBy: uuid('decided_by').references(() => users.id),
    decidedAt: timestamp('decided_at', { withTimezone: true }),
    /** Health tier: never logged. */
    decisionNote: text('decision_note'),
  },
  (table) => [
    index('attendance_justifications_athlete_period_idx').on(
      table.athleteId,
      table.fromDate,
      table.toDate,
    ),
    index('attendance_justifications_status_idx').on(table.status),
    check('attendance_justifications_to_after_from', sql`${table.toDate} >= ${table.fromDate}`),
    // Both ends count: at most 31 days.
    check('attendance_justifications_max_days', sql`${table.toDate} - ${table.fromDate} <= 30`),
    check(
      'attendance_justifications_decided_columns',
      sql`(${table.status} in ('accepted', 'refused')) = (${table.decidedBy} is not null)
        and (${table.status} in ('accepted', 'refused')) = (${table.decidedAt} is not null)`,
    ),
  ],
);

/**
 * A closed month opened again by management or admin, with a reason (M6-D12). At most one row per
 * month has `closed_at` null, even after `closes_at` has passed.
 */
export const attendanceMonthReopenings = pgTable(
  'attendance_month_reopenings',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /** The first day of the reopened month. */
    month: date('month').notNull(),
    reason: text('reason').notNull(),
    reopenedBy: uuid('reopened_by')
      .notNull()
      .references(() => users.id),
    reopenedAt: timestamp('reopened_at', { withTimezone: true }).notNull().defaultNow(),
    closesAt: timestamp('closes_at', { withTimezone: true }).notNull(),
    closedAt: timestamp('closed_at', { withTimezone: true }),
    closedBy: uuid('closed_by').references(() => users.id),
  },
  (table) => [
    uniqueIndex('attendance_month_reopenings_open_month_unique')
      .on(table.month)
      .where(sql`${table.closedAt} is null`),
  ],
);
