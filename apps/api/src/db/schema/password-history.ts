import { bigint, index, pgTable, timestamp, uuid, varchar } from 'drizzle-orm/pg-core';
import { users } from './users.js';

/**
 * The last argon2id hashes of each user's passwords, the current one included (DEV-338), so a
 * password can't be set again. Kept to `PASSWORD_HISTORY_SIZE` rows per user by the service.
 * Never holds a plain password; `id` grows with every row, so it orders them even when two rows
 * share a timestamp.
 */
export const passwordHistory = pgTable(
  'password_history',
  {
    id: bigint('id', { mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    passwordHash: varchar('password_hash').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('password_history_user_id_idx').on(table.userId, table.id)],
);
