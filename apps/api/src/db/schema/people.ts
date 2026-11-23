import { char, date, pgTable, timestamp, uuid, varchar } from 'drizzle-orm/pg-core';
import { sexEnum } from './enums.js';

/** One row per human. A guardian who is also an athlete is one person. */
export const people = pgTable('people', {
  id: uuid('id').primaryKey().defaultRandom(),
  fullName: varchar('full_name').notNull(),
  /** Digits only; required for athletes and guardians (app rule); locked after registration. */
  cpf: varchar('cpf', { length: 11 }).unique(),
  rg: varchar('rg'),
  birthDate: date('birth_date'),
  sex: sexEnum('sex'),
  phone: varchar('phone'),
  /** Contact only; the login email lives in `users`. */
  contactEmail: varchar('contact_email'),
  addressZip: varchar('address_zip'),
  addressStreet: varchar('address_street'),
  addressNumber: varchar('address_number'),
  addressComplement: varchar('address_complement'),
  addressDistrict: varchar('address_district'),
  addressCity: varchar('address_city'),
  addressState: char('address_state', { length: 2 }),
  /** References `files.id`; the foreign key is added in M4, when `files` exists. */
  photoFileId: uuid('photo_file_id'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
});
