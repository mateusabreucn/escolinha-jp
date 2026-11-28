import {
  date,
  inet,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { athletes } from './athletes.js';
import { documentTypes } from './catalogs.js';
import { documentStatusEnum, enrollmentStatusEnum } from './enums.js';
import { files } from './files.js';
import { users } from './users.js';

/** A public enrollment request. Approval matches existing people by CPF before creating any. */
export const enrollments = pgTable('enrollments', {
  id: uuid('id').primaryKey().defaultRandom(),
  /** INS-<year>-<NNNN>, number from `enrollment_protocol_seq`. */
  protocol: varchar('protocol').notNull().unique(),
  status: enrollmentStatusEnum('status').notNull().default('pending'),
  /** Snapshot of the submitted form, validated by Zod, including guardians. */
  formData: jsonb('form_data').notNull(),
  submittedAt: timestamp('submitted_at', { withTimezone: true }).notNull(),
  submittedIp: inet('submitted_ip'),
  reviewedBy: uuid('reviewed_by').references(() => users.id),
  reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
  rejectionReason: text('rejection_reason'),
  /** Set on approval. */
  athleteId: uuid('athlete_id')
    .unique()
    .references(() => athletes.id),
});

/**
 * Files uploaded with a public enrollment, before any athlete exists. This table is what
 * authorises a download of such a file; `files.kind` is only a label. The 6-file limit is an
 * API rule, not a database one.
 */
export const enrollmentFiles = pgTable('enrollment_files', {
  id: uuid('id').primaryKey().defaultRandom(),
  enrollmentId: uuid('enrollment_id')
    .notNull()
    .references(() => enrollments.id),
  fileId: uuid('file_id')
    .notNull()
    .unique()
    .references(() => files.id),
  documentTypeId: uuid('document_type_id')
    .notNull()
    .references(() => documentTypes.id),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

/** The athlete's digital folder. A resubmission creates a new version; nothing is deleted. */
export const athleteDocuments = pgTable(
  'athlete_documents',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    athleteId: uuid('athlete_id')
      .notNull()
      .references(() => athletes.id),
    /** Where the file came from when it arrived through an enrollment. */
    enrollmentId: uuid('enrollment_id').references(() => enrollments.id),
    /** Plain uuid: `event_participations` arrives in M7 (same pattern as `people.photo_file_id` in M3). */
    eventParticipationId: uuid('event_participation_id'),
    documentTypeId: uuid('document_type_id')
      .notNull()
      .references(() => documentTypes.id),
    fileId: uuid('file_id')
      .notNull()
      .references(() => files.id),
    version: integer('version').notNull().default(1),
    status: documentStatusEnum('status').notNull().default('pending'),
    expiresAt: date('expires_at'),
    uploadedBy: uuid('uploaded_by').references(() => users.id),
    reviewedBy: uuid('reviewed_by').references(() => users.id),
    reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
    reviewNote: text('review_note'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique('athlete_documents_athlete_type_version_unique').on(
      table.athleteId,
      table.documentTypeId,
      table.version,
    ),
  ],
);
