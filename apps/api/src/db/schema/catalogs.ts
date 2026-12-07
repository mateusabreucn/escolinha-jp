import { sql } from 'drizzle-orm';
import {
  type AnyPgColumn,
  boolean,
  check,
  integer,
  pgTable,
  primaryKey,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import {
  betterDirectionEnum,
  disciplineKindEnum,
  documentRequirementEnum,
  measurementEnum,
  sexEnum,
} from './enums.js';

/** An athlete's category is computed from the birth year, never stored. */
export const categories = pgTable('categories', {
  id: uuid('id').primaryKey().defaultRandom(),
  /** Stable key of a seeded row; null for the ones management creates. */
  code: varchar('code').unique(),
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
  /** Stable key of a seeded row; null for the ones management creates. */
  code: varchar('code').unique(),
  name: varchar('name').notNull(),
  active: boolean('active').notNull().default(true),
});

/** One row per event and spec (implement weight, hurdle height): marks must be comparable. */
export const disciplines = pgTable(
  'disciplines',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    modalityId: uuid('modality_id')
      .notNull()
      .references(() => modalities.id),
    /** Stable key of a seeded row; null for the ones management creates. */
    code: varchar('code').unique(),
    name: varchar('name').notNull(),
    measurement: measurementEnum('measurement').notNull(),
    /** time: lower; distance and height: higher. */
    better: betterDirectionEnum('better').notNull(),
    /** `combined` exactly when measured in points. */
    kind: disciplineKindEnum('kind').notNull().default('individual'),
    /** Flat running events only: used for speed. */
    distanceM: integer('distance_m'),
    windMeasured: boolean('wind_measured').notNull().default(false),
    /** True for the rows of the CBAt programme (N12). */
    official: boolean('official').notNull().default(false),
    active: boolean('active').notNull().default(true),
  },
  (table) => [
    check(
      'disciplines_combined_is_points',
      sql`(${table.kind} = 'combined') = (${table.measurement} = 'points')`,
    ),
    check('disciplines_distance_positive', sql`${table.distanceM} > 0`),
  ],
);

/** The CBAt programme per category and sex. Only used to suggest, never to block. */
export const categoryDisciplines = pgTable(
  'category_disciplines',
  {
    categoryId: uuid('category_id')
      .notNull()
      .references(() => categories.id),
    sex: sexEnum('sex').notNull(),
    disciplineId: uuid('discipline_id')
      .notNull()
      .references(() => disciplines.id),
  },
  (table) => [primaryKey({ columns: [table.categoryId, table.sex, table.disciplineId] })],
);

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
