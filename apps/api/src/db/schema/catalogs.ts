import { type AnyPgColumn, boolean, integer, pgTable, uuid, varchar } from 'drizzle-orm/pg-core';
import { betterDirectionEnum, documentRequirementEnum, measurementEnum } from './enums.js';

/** An athlete's category is computed from the birth year, never stored. */
export const categories = pgTable('categories', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: varchar('name').notNull(),
  /** Age in the year = reference year minus birth year (CBAt). */
  ageMin: integer('age_min'),
  ageMax: integer('age_max'),
  position: integer('position').notNull(),
  active: boolean('active').notNull().default(true),
});

export const technicalLevels = pgTable('technical_levels', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: varchar('name').notNull(),
  position: integer('position').notNull(),
  active: boolean('active').notNull().default(true),
});

export const modalities = pgTable('modalities', {
  id: uuid('id').primaryKey().defaultRandom(),
  /** Null = parent modality. Depth at most 2, enforced by the service. */
  parentId: uuid('parent_id').references((): AnyPgColumn => modalities.id),
  name: varchar('name').notNull(),
  active: boolean('active').notNull().default(true),
});

export const disciplines = pgTable('disciplines', {
  id: uuid('id').primaryKey().defaultRandom(),
  modalityId: uuid('modality_id')
    .notNull()
    .references(() => modalities.id),
  name: varchar('name').notNull(),
  measurement: measurementEnum('measurement').notNull(),
  /** time: lower; distance and height: higher. */
  better: betterDirectionEnum('better').notNull(),
  active: boolean('active').notNull().default(true),
});

export const documentTypes = pgTable('document_types', {
  id: uuid('id').primaryKey().defaultRandom(),
  code: varchar('code').unique(),
  name: varchar('name').notNull(),
  requirement: documentRequirementEnum('requirement').notNull(),
  minorsOnly: boolean('minors_only').notNull().default(false),
  /** Null = never expires. */
  validityMonths: integer('validity_months'),
  active: boolean('active').notNull().default(true),
});

export const locations = pgTable('locations', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: varchar('name').notNull(),
  address: varchar('address'),
  active: boolean('active').notNull().default(true),
});
