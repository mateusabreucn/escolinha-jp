import { pgTable, timestamp, uuid, varchar } from 'drizzle-orm/pg-core';
import { tokenTypeEnum } from './enums.js';
import { users } from './users.js';

/** Single-use invite and password-reset tokens, stored hashed. */
export const userTokens = pgTable('user_tokens', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id')
    .notNull()
    .references(() => users.id),
  type: tokenTypeEnum('type').notNull(),
  tokenHash: varchar('token_hash').notNull().unique(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  usedAt: timestamp('used_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});
