import { pgTable, primaryKey, timestamp, uuid } from 'drizzle-orm/pg-core';
import { roleEnum } from './enums.js';
import { users } from './users.js';

/** Stored roles only. athlete and guardian are derived from the person's related rows. */
export const userRoles = pgTable(
  'user_roles',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    role: roleEnum('role').notNull(),
    grantedBy: uuid('granted_by').references(() => users.id),
    grantedAt: timestamp('granted_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.role] })],
);
