import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { sitePartnerKindEnum } from './enums.js';
import { files } from './files.js';

export interface SiteAboutNumber {
  label: string;
  value: string;
}

/**
 * Single-row table (id = 1) holding the public site's texts, photos, section switches and active
 * circuit year (M9-D4, D5, D22).
 */
export const siteSettings = pgTable(
  'site_settings',
  {
    id: integer('id').primaryKey(),
    activeCircuitYear: integer('active_circuit_year').notNull(),
    heroHeadline: varchar('hero_headline', { length: 80 }),
    heroSubline: varchar('hero_subline', { length: 160 }),
    heroImageFileId: uuid('hero_image_file_id').references(() => files.id),
    /** Limited Markdown (M8-D5), up to 2000 chars. */
    aboutText: text('about_text'),
    aboutImageFileId: uuid('about_image_file_id').references(() => files.id),
    /** Up to 4 `{ label, value }` items shown beside "Quem somos" (M9-D4). */
    aboutNumbers: jsonb('about_numbers')
      .$type<SiteAboutNumber[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    instagramUrl: varchar('instagram_url', { length: 500 }),
    whatsapp: varchar('whatsapp', { length: 30 }),
    openingHours: varchar('opening_hours', { length: 160 }),
    directionsNote: varchar('directions_note', { length: 240 }),
    mapUrl: varchar('map_url', { length: 500 }),
    showRaces: boolean('show_races').notNull().default(true),
    showAbout: boolean('show_about').notNull().default(true),
    showPartners: boolean('show_partners').notNull().default(true),
    showNews: boolean('show_news').notNull().default(true),
    showEvents: boolean('show_events').notNull().default(true),
    /** Panel-only marker for demo seed content (M9-D22); never returned by public reads. */
    sampleContent: boolean('sample_content').notNull().default(false),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    check('site_settings_single_row', sql`${table.id} = 1`),
    check(
      'site_settings_active_circuit_year_range',
      sql`${table.activeCircuitYear} between 2000 and 2100`,
    ),
    check(
      'site_settings_about_text_length',
      sql`${table.aboutText} is null or char_length(${table.aboutText}) <= 2000`,
    ),
    check(
      'site_settings_about_numbers_max_4',
      sql`jsonb_typeof(${table.aboutNumbers}) = 'array' and jsonb_array_length(${table.aboutNumbers}) <= 4`,
    ),
  ],
);

/**
 * Street race stages of a yearly circuit shown on the public site (M9-D2, D22).
 * Races of other years stay stored and editable when `site_settings.active_circuit_year` changes.
 */
export const siteRaces = pgTable(
  'site_races',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    circuitYear: integer('circuit_year').notNull(),
    title: varchar('title', { length: 120 }).notNull(),
    raceDate: date('race_date').notNull(),
    city: varchar('city', { length: 120 }).notNull(),
    place: varchar('place', { length: 160 }),
    imageFileId: uuid('image_file_id').references(() => files.id),
    registrationUrl: varchar('registration_url', { length: 500 }),
    note: varchar('note', { length: 120 }),
    /** Panel-only marker for demo seed content (M9-D22); never returned by public reads. */
    isSample: boolean('is_sample').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    index('site_races_circuit_year_date_idx').on(table.circuitYear, table.raceDate),
    check('site_races_circuit_year_range', sql`${table.circuitYear} between 2000 and 2100`),
  ],
);

/**
 * Sponsors, partners and institutional supporters shown in grouped rows on the public site (M9-D3, D22).
 * `site_partners_kind_position_unique` is `DEFERRABLE INITIALLY DEFERRED` in SQL so two rows can
 * swap positions inside one transaction.
 */
export const sitePartners = pgTable(
  'site_partners',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    kind: sitePartnerKindEnum('kind').notNull(),
    name: varchar('name', { length: 120 }).notNull(),
    logoFileId: uuid('logo_file_id').references(() => files.id),
    linkUrl: varchar('link_url', { length: 500 }),
    position: integer('position').notNull(),
    active: boolean('active').notNull().default(true),
    /** Panel-only marker for demo seed content (M9-D22); never returned by public reads. */
    isSample: boolean('is_sample').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    unique('site_partners_kind_position_unique').on(table.kind, table.position),
    check('site_partners_position_non_negative', sql`${table.position} >= 0`),
  ],
);
