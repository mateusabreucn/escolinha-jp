import { check, integer, pgTable, varchar } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';

/** Single-row table (id = 1) holding the foundation's data and attendance thresholds. */
export const foundationSettings = pgTable(
  'foundation_settings',
  {
    id: integer('id').primaryKey(),
    name: varchar('name'),
    cnpj: varchar('cnpj'),
    address: varchar('address'),
    phone: varchar('phone'),
    email: varchar('email'),
    lowAttendanceThreshold: integer('low_attendance_threshold').notNull().default(60),
    lowAttendanceMinDays: integer('low_attendance_min_days').notNull().default(3),
    /** "E-mail de avisos da gestão" (M6-D21). Empty: the monthly attendance email is not sent. */
    noticeEmail: varchar('notice_email'),
  },
  (table) => [check('foundation_settings_single_row', sql`${table.id} = 1`)],
);
