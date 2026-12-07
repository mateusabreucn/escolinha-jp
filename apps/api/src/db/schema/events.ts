import { sql } from 'drizzle-orm';
import {
  boolean,
  char,
  check,
  foreignKey,
  index,
  integer,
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
  documentStatusEnum,
  eventAccessEnum,
  eventTypeEnum,
  participationOriginEnum,
  rsvpEnum,
} from './enums.js';
import { files } from './files.js';
import { users } from './users.js';

/** An event of any kind (M7-D2). Open to everyone, or exclusive to the convoked (M7-D4). */
export const events = pgTable(
  'events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    title: varchar('title').notNull(),
    type: eventTypeEnum('type').notNull(),
    access: eventAccessEnum('access').notNull().default('exclusive'),
    startsAt: timestamp('starts_at', { withTimezone: true }).notNull(),
    endsAt: timestamp('ends_at', { withTimezone: true }).notNull(),
    locationText: varchar('location_text'),
    city: varchar('city'),
    state: char('state', { length: 2 }),
    /** External competitions only, like `organizerName`. */
    level: competitionLevelEnum('level'),
    organizerName: varchar('organizer_name'),
    description: text('description'),
    infoUrl: varchar('info_url'),
    resultsUrl: varchar('results_url'),
    /** Open events only (M7-D37). */
    showOnWebsite: boolean('show_on_website').notNull().default(false),
    countsForAttendance: boolean('counts_for_attendance').notNull().default(false),
    requiresTravelAuthorization: boolean('requires_travel_authorization').notNull().default(false),
    /** The event's own PDF; without it the default in `foundation_settings` applies (M7-D11). */
    authorizationTemplateFileId: uuid('authorization_template_file_id')
      .unique()
      .references(() => files.id),
    cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
    cancelledBy: uuid('cancelled_by').references(() => users.id),
    cancelReason: text('cancel_reason'),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    index('events_starts_at_idx').on(table.startsAt),
    check('events_ends_after_starts', sql`${table.endsAt} > ${table.startsAt}`),
    check(
      'events_cancel_columns_together',
      sql`num_nulls(${table.cancelledAt}, ${table.cancelledBy}, ${table.cancelReason}) in (0, 3)`,
    ),
    check(
      'events_competition_fields_only_for_competitions',
      sql`${table.type} = 'external_competition'
        or num_nonnulls(${table.level}, ${table.organizerName}) = 0`,
    ),
    check(
      'events_website_requires_open_event',
      sql`not ${table.showOnWebsite} or ${table.access} = 'open'`,
    ),
  ],
);

/** The competition's categories, only used to suggest disciplines. */
export const eventCategories = pgTable(
  'event_categories',
  {
    eventId: uuid('event_id')
      .notNull()
      .references(() => events.id),
    categoryId: uuid('category_id')
      .notNull()
      .references(() => categories.id),
  },
  (table) => [primaryKey({ columns: [table.eventId, table.categoryId] })],
);

/**
 * An athlete in an event, convoked by staff or joined (M7-D5, D6). The travel authorization status
 * is derived from `travel_authorizations`, never stored here (M7-D11).
 */
export const eventParticipations = pgTable(
  'event_participations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    eventId: uuid('event_id')
      .notNull()
      .references(() => events.id),
    athleteId: uuid('athlete_id')
      .notNull()
      .references(() => athletes.id),
    origin: participationOriginEnum('origin').notNull(),
    rsvp: rsvpEnum('rsvp').notNull().default('pending'),
    /** The last writer: athlete, guardian or staff (M7-D7). */
    rsvpBy: uuid('rsvp_by').references(() => users.id),
    rsvpAt: timestamp('rsvp_at', { withTimezone: true }),
    addedBy: uuid('added_by')
      .notNull()
      .references(() => users.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique('event_participations_event_athlete_unique').on(table.eventId, table.athleteId),
    index('event_participations_athlete_idx').on(table.athleteId),
    check(
      'event_participations_rsvp_pair',
      sql`(${table.rsvpBy} is null) = (${table.rsvpAt} is null)`,
    ),
  ],
);

/** The disciplines an athlete is entered in (M7-D9). */
export const participationDisciplines = pgTable(
  'participation_disciplines',
  {
    participationId: uuid('participation_id').notNull(),
    disciplineId: uuid('discipline_id')
      .notNull()
      .references(() => disciplines.id),
  },
  (table) => [
    primaryKey({ columns: [table.participationId, table.disciplineId] }),
    // Named by hand: the generated name passes Postgres' 63 characters.
    foreignKey({
      name: 'participation_disciplines_participation_fk',
      columns: [table.participationId],
      foreignColumns: [eventParticipations.id],
    }),
  ],
);

/** Versions of the signed travel authorization of one participation; nothing is deleted. */
export const travelAuthorizations = pgTable(
  'travel_authorizations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    participationId: uuid('participation_id').notNull(),
    version: integer('version').notNull(),
    fileId: uuid('file_id')
      .notNull()
      .unique()
      .references(() => files.id),
    status: documentStatusEnum('status').notNull().default('pending'),
    uploadedBy: uuid('uploaded_by')
      .notNull()
      .references(() => users.id),
    uploadedAt: timestamp('uploaded_at', { withTimezone: true }).notNull().defaultNow(),
    reviewedBy: uuid('reviewed_by').references(() => users.id),
    reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
    reviewNote: text('review_note'),
  },
  (table) => [
    // Named by hand: the generated name passes Postgres' 63 characters.
    foreignKey({
      name: 'travel_authorizations_participation_fk',
      columns: [table.participationId],
      foreignColumns: [eventParticipations.id],
    }),
    unique('travel_authorizations_participation_version_unique').on(
      table.participationId,
      table.version,
    ),
    check(
      'travel_authorizations_reviewed_columns',
      sql`(${table.status} <> 'pending') = (${table.reviewedBy} is not null)
        and (${table.status} <> 'pending') = (${table.reviewedAt} is not null)`,
    ),
    check(
      'travel_authorizations_resubmission_has_note',
      sql`${table.status} <> 'resubmit_requested' or ${table.reviewNote} is not null`,
    ),
  ],
);

/** Events the user has opened ("Nova convocação", M7-D12). */
export const eventViews = pgTable(
  'event_views',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    eventId: uuid('event_id')
      .notNull()
      .references(() => events.id),
    seenAt: timestamp('seen_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.eventId] })],
);

/** One ICS feed link per user (M7-D13). */
export const calendarFeedTokens = pgTable('calendar_feed_tokens', {
  userId: uuid('user_id')
    .primaryKey()
    .references(() => users.id),
  /** SHA-256 of the token, in hex. The token itself is never stored. */
  tokenHash: char('token_hash', { length: 64 }).notNull().unique(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});
