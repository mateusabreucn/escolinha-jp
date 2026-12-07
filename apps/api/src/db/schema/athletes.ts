import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { modalities, technicalLevels } from './catalogs.js';
import { athleteStatusEnum, guardianRelationshipEnum } from './enums.js';
import { people } from './people.js';
import { users } from './users.js';

/** Athletic data only; who the athlete is lives in `people`. */
export const athletes = pgTable(
  'athletes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    personId: uuid('person_id')
      .notNull()
      .unique()
      .references(() => people.id),
    /** From `athlete_registration_seq`; displayed as #001. */
    registrationNumber: integer('registration_number').notNull().unique(),
    schoolName: varchar('school_name'),
    schoolGrade: varchar('school_grade'),
    technicalLevelId: uuid('technical_level_id').references(() => technicalLevels.id),
    /** Health tier. */
    bloodType: varchar('blood_type'),
    /** Health tier. */
    allergies: text('allergies'),
    /** Health tier. */
    medicalNotes: text('medical_notes'),
    emergencyContactName: varchar('emergency_contact_name'),
    emergencyContactPhone: varchar('emergency_contact_phone'),
    shirtSize: varchar('shirt_size'),
    shortsSize: varchar('shorts_size'),
    shoeSize: integer('shoe_size'),
    imageConsent: boolean('image_consent').notNull().default(false),
    imageConsentAt: timestamp('image_consent_at', { withTimezone: true }),
    status: athleteStatusEnum('status').notNull().default('active'),
    enrolledAt: date('enrolled_at').notNull(),
    leftAt: date('left_at'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
    cbatNumber: varchar('cbat_number', { length: 12 }).unique(),
    cbatInscriptionValidUntil: date('cbat_inscription_valid_until'),
    /** Same tier as the CPF: never coaches (M7-D30). */
    susCardNumber: varchar('sus_card_number', { length: 15 }),
  },
  (table) => [
    check('athletes_sus_card_number_digits', sql`${table.susCardNumber} ~ '^[0-9]{15}$'`),
  ],
);

export const athleteModalities = pgTable(
  'athlete_modalities',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    athleteId: uuid('athlete_id')
      .notNull()
      .references(() => athletes.id),
    modalityId: uuid('modality_id')
      .notNull()
      .references(() => modalities.id),
    startedAt: date('started_at').notNull(),
    /** Null = active; history is kept. */
    endedAt: date('ended_at'),
  },
  (table) => [
    uniqueIndex('athlete_modalities_open_unique')
      .on(table.athleteId, table.modalityId)
      .where(sql`${table.endedAt} is null`),
  ],
);

export const athleteLevelHistory = pgTable('athlete_level_history', {
  id: uuid('id').primaryKey().defaultRandom(),
  athleteId: uuid('athlete_id')
    .notNull()
    .references(() => athletes.id),
  technicalLevelId: uuid('technical_level_id')
    .notNull()
    .references(() => technicalLevels.id),
  changedAt: timestamp('changed_at', { withTimezone: true }).notNull().defaultNow(),
  changedBy: uuid('changed_by').references(() => users.id),
});

/** Sensitive tier: athlete, linked guardians, management and admin. Never coaches. */
export const athleteSocioeconomic = pgTable('athlete_socioeconomic', {
  athleteId: uuid('athlete_id')
    .primaryKey()
    .references(() => athletes.id),
  familyIncomeRange: varchar('family_income_range'),
  householdSize: integer('household_size'),
  /** public / private. */
  schoolType: varchar('school_type'),
  socialProgram: boolean('social_program'),
  /** Extra fields from the prefecture model; unused until it arrives. */
  extra: jsonb('extra'),
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});

export const athleteGuardians = pgTable(
  'athlete_guardians',
  {
    athleteId: uuid('athlete_id')
      .notNull()
      .references(() => athletes.id),
    guardianPersonId: uuid('guardian_person_id')
      .notNull()
      .references(() => people.id),
    relationship: guardianRelationshipEnum('relationship').notNull(),
    isPrimary: boolean('is_primary').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.athleteId, table.guardianPersonId] }),
    /** The primary key starts with athlete_id; this serves "which athletes is this person a guardian of". */
    index('athlete_guardians_guardian_person_id_idx').on(table.guardianPersonId),
    uniqueIndex('athlete_guardians_primary_unique')
      .on(table.athleteId)
      .where(sql`${table.isPrimary}`),
  ],
);
