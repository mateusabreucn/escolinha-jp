import { pgTable, primaryKey, timestamp, varchar } from 'drizzle-orm/pg-core';

/**
 * Ledger of the scheduler: one row per job and period, inserted in the same transaction as the
 * job's effect, so a restart or a second instance never repeats it (M6-D22).
 */
export const scheduledRuns = pgTable(
  'scheduled_runs',
  {
    job: varchar('job').notNull(),
    /** The period covered, for example the month of the monthly email. */
    period: varchar('period').notNull(),
    ranAt: timestamp('ran_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.job, table.period] })],
);
