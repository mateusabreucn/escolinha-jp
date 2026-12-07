import { check, foreignKey, integer, pgTable, unique, uuid, varchar } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { files } from './files.js';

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
    /** CBAt club data and the default travel authorization template (M7-D31). */
    cbatClubCode: varchar('cbat_club_code'),
    cbatClubAcronym: varchar('cbat_club_acronym'),
    travelAuthorizationTemplateFileId: uuid('travel_authorization_template_file_id'),
  },
  (table) => [
    check('foundation_settings_single_row', sql`${table.id} = 1`),
    // Both named by hand: the generated names pass Postgres' 63 characters.
    unique('foundation_settings_travel_template_file_unique').on(
      table.travelAuthorizationTemplateFileId,
    ),
    foreignKey({
      name: 'foundation_settings_travel_template_file_fk',
      columns: [table.travelAuthorizationTemplateFileId],
      foreignColumns: [files.id],
    }),
  ],
);
