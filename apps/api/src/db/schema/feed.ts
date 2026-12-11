import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { athletes } from './athletes.js';
import { postTargetKindEnum, postTargetRoleEnum, postTypeEnum } from './enums.js';
import { files } from './files.js';
import { groups } from './groups-and-trainings.js';
import { users } from './users.js';

/**
 * A Mural post (M8-D1, D4, D7, D11). Soft-deleted posts (`deleted_at`) vanish from every read.
 * Public posts (`is_public`) carry no per-post image authorization (M8-D7).
 */
export const posts = pgTable(
  'posts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    type: postTypeEnum('type').notNull(),
    title: varchar('title', { length: 120 }).notNull(),
    /** Limited Markdown (M8-D5), up to 5000 chars; nullable only when `type = 'poll'`. */
    body: text('body'),
    authorUserId: uuid('author_user_id')
      .notNull()
      .references(() => users.id),
    important: boolean('important').notNull().default(false),
    pinnedAt: timestamp('pinned_at', { withTimezone: true }),
    pinnedBy: uuid('pinned_by').references(() => users.id),
    isPublic: boolean('is_public').notNull().default(false),
    commentsOpen: boolean('comments_open').notNull().default(true),
    /** Poll columns: all null unless `type = 'poll'`, and `poll_multiple` is required for polls. */
    pollMultiple: boolean('poll_multiple'),
    pollClosesAt: timestamp('poll_closes_at', { withTimezone: true }),
    pollClosedAt: timestamp('poll_closed_at', { withTimezone: true }),
    editedAt: timestamp('edited_at', { withTimezone: true }),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
    deletedBy: uuid('deleted_by').references(() => users.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    index('posts_feed_order_idx')
      .on(table.pinnedAt.desc().nullsLast(), table.createdAt.desc().nullsFirst())
      .where(sql`${table.deletedAt} is null`),
    index('posts_author_idx').on(table.authorUserId),
    check('posts_body_length', sql`${table.body} is null or char_length(${table.body}) <= 5000`),
    check(
      'posts_body_required_unless_poll',
      sql`${table.type} = 'poll' or ${table.body} is not null`,
    ),
    check('posts_pinned_pair', sql`(${table.pinnedAt} is null) = (${table.pinnedBy} is null)`),
    check('posts_deleted_pair', sql`(${table.deletedAt} is null) = (${table.deletedBy} is null)`),
    check(
      'posts_poll_columns_only_for_polls',
      sql`${table.type} = 'poll'
        or num_nonnulls(${table.pollMultiple}, ${table.pollClosesAt}, ${table.pollClosedAt}) = 0`,
    ),
    check(
      'posts_poll_requires_multiple',
      sql`${table.type} <> 'poll' or ${table.pollMultiple} is not null`,
    ),
    check('posts_public_not_poll', sql`not ${table.isPublic} or ${table.type} <> 'poll'`),
  ],
);

/** Audience target of a post (M8-D2). The audience is the union of its rows. */
export const postTargets = pgTable(
  'post_targets',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    postId: uuid('post_id')
      .notNull()
      .references(() => posts.id),
    kind: postTargetKindEnum('kind').notNull(),
    role: postTargetRoleEnum('role'),
    groupId: uuid('group_id').references(() => groups.id),
    athleteId: uuid('athlete_id').references(() => athletes.id),
  },
  (table) => [
    uniqueIndex('post_targets_post_everyone_unique')
      .on(table.postId)
      .where(sql`${table.kind} = 'everyone'`),
    uniqueIndex('post_targets_post_role_unique')
      .on(table.postId, table.role)
      .where(sql`${table.kind} = 'role'`),
    uniqueIndex('post_targets_post_group_unique')
      .on(table.postId, table.groupId)
      .where(sql`${table.kind} = 'group'`),
    uniqueIndex('post_targets_post_athlete_unique')
      .on(table.postId, table.athleteId)
      .where(sql`${table.kind} = 'athlete'`),
    index('post_targets_group_idx').on(table.groupId),
    index('post_targets_athlete_idx').on(table.athleteId),
    check(
      'post_targets_kind_matches_column',
      sql`(${table.kind} = 'everyone' and num_nonnulls(${table.role}, ${table.groupId}, ${table.athleteId}) = 0)
        or (${table.kind} = 'role' and ${table.role} is not null and num_nonnulls(${table.groupId}, ${table.athleteId}) = 0)
        or (${table.kind} = 'group' and ${table.groupId} is not null and num_nonnulls(${table.role}, ${table.athleteId}) = 0)
        or (${table.kind} = 'athlete' and ${table.athleteId} is not null and num_nonnulls(${table.role}, ${table.groupId}) = 0)`,
    ),
  ],
);

/** Ordered images attached to a post (M8-D6). Up to 6 per post is enforced by the API. */
export const postImages = pgTable(
  'post_images',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    postId: uuid('post_id')
      .notNull()
      .references(() => posts.id),
    fileId: uuid('file_id')
      .notNull()
      .unique()
      .references(() => files.id),
    /** Public metadata-stripped copy of the image while the post is public (M9-D10). */
    publicFileId: uuid('public_file_id')
      .unique()
      .references(() => files.id),
    position: smallint('position').notNull(),
    caption: varchar('caption', { length: 200 }),
  },
  (table) => [
    unique('post_images_post_position_unique').on(table.postId, table.position),
    check('post_images_position_non_negative', sql`${table.position} >= 0`),
  ],
);

/** Ordered options of a poll post (M8-D11). */
export const pollOptions = pgTable(
  'poll_options',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    postId: uuid('post_id')
      .notNull()
      .references(() => posts.id),
    position: smallint('position').notNull(),
    label: varchar('label', { length: 100 }).notNull(),
  },
  (table) => [
    unique('poll_options_post_position_unique').on(table.postId, table.position),
    check('poll_options_position_non_negative', sql`${table.position} >= 0`),
  ],
);

/**
 * Votes on a poll option (M8-D11). `post_id` is denormalised for per-user counts; one vote set per
 * user is enforced in the service under a row lock on the post, not in the database.
 */
export const pollVotes = pgTable(
  'poll_votes',
  {
    optionId: uuid('option_id')
      .notNull()
      .references(() => pollOptions.id),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    postId: uuid('post_id')
      .notNull()
      .references(() => posts.id),
    votedAt: timestamp('voted_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.optionId, table.userId] }),
    index('poll_votes_post_user_idx').on(table.postId, table.userId),
  ],
);

/** Likes on a post (M8-D9). One like per user per post. */
export const postLikes = pgTable(
  'post_likes',
  {
    postId: uuid('post_id')
      .notNull()
      .references(() => posts.id),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.postId, table.userId] })],
);

/**
 * Comments on a post (M8-D10). Soft-deleted comments stay in the thread with `body` blanked and
 * `deleted_at`/`deleted_by` set; previous text lives only in `audit_logs`.
 */
export const postComments = pgTable(
  'post_comments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    postId: uuid('post_id')
      .notNull()
      .references(() => posts.id),
    authorUserId: uuid('author_user_id')
      .notNull()
      .references(() => users.id),
    body: text('body').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    editedAt: timestamp('edited_at', { withTimezone: true }),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
    deletedBy: uuid('deleted_by').references(() => users.id),
  },
  (table) => [
    index('post_comments_post_created_idx').on(table.postId, table.createdAt),
    check('post_comments_body_length', sql`char_length(${table.body}) <= 2000`),
    check(
      'post_comments_deleted_pair',
      sql`(${table.deletedAt} is null) = (${table.deletedBy} is null)`,
    ),
  ],
);

/** Per-user "seen until" marker for the Mural badge, without per-post read receipts (M8-D12). */
export const feedReads = pgTable('feed_reads', {
  userId: uuid('user_id')
    .primaryKey()
    .references(() => users.id),
  seenAt: timestamp('seen_at', { withTimezone: true }).notNull().defaultNow(),
});
