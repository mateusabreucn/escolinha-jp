import { integer, jsonb, pgTable, text, timestamp, uuid, varchar } from 'drizzle-orm/pg-core';
import { emailStatusEnum } from './enums.js';

/** Queue of outgoing emails. The worker picks rows with FOR UPDATE SKIP LOCKED. */
export const emailOutbox = pgTable('email_outbox', {
  id: uuid('id').primaryKey().defaultRandom(),
  toEmail: varchar('to_email').notNull(),
  /** For example `invite`, `password_reset`, `low_attendance_weekly`. */
  template: varchar('template').notNull(),
  payload: jsonb('payload'),
  status: emailStatusEnum('status').notNull().default('queued'),
  attempts: integer('attempts').notNull().default(0),
  nextAttemptAt: timestamp('next_attempt_at', { withTimezone: true }),
  sentAt: timestamp('sent_at', { withTimezone: true }),
  error: text('error'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});
