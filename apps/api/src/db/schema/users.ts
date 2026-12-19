import { sql } from 'drizzle-orm';
import { check, pgTable, timestamp, uuid, varchar } from 'drizzle-orm/pg-core';
import { userStatusEnum } from './enums.js';
import { people } from './people.js';

/** Login data only. Personal data lives in `people`. */
export const users = pgTable(
  'users',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    personId: uuid('person_id')
      .notNull()
      .unique()
      .references(() => people.id),
    /** Login email, always stored lower-case (enforced by a check constraint). */
    email: varchar('email').notNull().unique(),
    /** argon2id; null while the user is invited. */
    passwordHash: varchar('password_hash'),
    /**
     * When the password must be changed: one year after it was set (DEV-338). Null while the user
     * is invited, so it has no password. Enforced at login by DEV-339.
     */
    passwordExpiresAt: timestamp('password_expires_at', { withTimezone: true }),
    status: userStatusEnum('status').notNull().default('invited'),
    lastLoginAt: timestamp('last_login_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [check('users_email_lowercase', sql`${table.email} = lower(${table.email})`)],
);
