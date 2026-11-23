import {
  bigserial,
  index,
  inet,
  jsonb,
  pgTable,
  timestamp,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { users } from './users.js';

/**
 * Append-only: a database trigger (see the identity migration) raises on UPDATE, DELETE and
 * TRUNCATE. Sensitive fields (health, socioeconomic) list field names only, never values.
 */
export const auditLogs = pgTable(
  'audit_logs',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    actorUserId: uuid('actor_user_id').references(() => users.id),
    /** For example `athlete.update`, `document.approve`, `role.grant`. */
    action: varchar('action').notNull(),
    entity: varchar('entity').notNull(),
    entityId: uuid('entity_id'),
    changes: jsonb('changes'),
    ip: inet('ip'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('audit_logs_entity_idx').on(table.entity, table.entityId),
    index('audit_logs_actor_user_id_idx').on(table.actorUserId),
    index('audit_logs_created_at_idx').on(table.createdAt),
  ],
);
