import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  integer,
  pgTable,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { athletes } from './athletes.js';
import { stockMovementKindEnum, stockMovementReasonEnum } from './enums.js';
import { users } from './users.js';

/** Inventory category catalog (M8-D22). Default categories are seeded by migration 0012. */
export const inventoryCategories = pgTable('inventory_categories', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: varchar('name', { length: 80 }).notNull().unique(),
  active: boolean('active').notNull().default(true),
  sortOrder: integer('sort_order').notNull().default(0),
});

/** Inventory item (M8-D16). Loanable items (e.g. uniforms) leave stock only through loans. */
export const inventoryItems = pgTable(
  'inventory_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    categoryId: uuid('category_id')
      .notNull()
      .references(() => inventoryCategories.id),
    name: varchar('name', { length: 120 }).notNull(),
    description: varchar('description', { length: 500 }),
    loanable: boolean('loanable').notNull().default(false),
    active: boolean('active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex('inventory_items_category_name_active_unique')
      .on(table.categoryId, table.name)
      .where(sql`${table.active}`),
  ],
);

/**
 * Size/model variant of an inventory item (M8-D16, D19).
 * `quantity` changes only through an append-only `stock_movements` row in the same transaction.
 */
export const inventoryVariants = pgTable(
  'inventory_variants',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    itemId: uuid('item_id')
      .notNull()
      .references(() => inventoryItems.id),
    label: varchar('label', { length: 40 }).notNull(),
    quantity: integer('quantity').notNull().default(0),
    minQuantity: integer('min_quantity').notNull().default(0),
    active: boolean('active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    unique('inventory_variants_item_label_unique').on(table.itemId, table.label),
    check('inventory_variants_quantity_non_negative', sql`${table.quantity} >= 0`),
    check('inventory_variants_min_quantity_non_negative', sql`${table.minQuantity} >= 0`),
  ],
);

/**
 * Uniform loan to an athlete (M8-D18). Supports partial returns and losses; `closed_at` is set
 * exactly when `returned_quantity + lost_quantity = quantity`.
 */
export const uniformLoans = pgTable(
  'uniform_loans',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    athleteId: uuid('athlete_id')
      .notNull()
      .references(() => athletes.id),
    variantId: uuid('variant_id')
      .notNull()
      .references(() => inventoryVariants.id),
    quantity: integer('quantity').notNull(),
    returnedQuantity: integer('returned_quantity').notNull().default(0),
    lostQuantity: integer('lost_quantity').notNull().default(0),
    note: varchar('note', { length: 200 }),
    lentBy: uuid('lent_by')
      .notNull()
      .references(() => users.id),
    lentAt: timestamp('lent_at', { withTimezone: true }).notNull().defaultNow(),
    closedAt: timestamp('closed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('uniform_loans_athlete_idx').on(table.athleteId),
    index('uniform_loans_open_idx')
      .on(table.closedAt)
      .where(sql`${table.closedAt} is null`),
    check('uniform_loans_quantity_range', sql`${table.quantity} between 1 and 20`),
    check('uniform_loans_returned_non_negative', sql`${table.returnedQuantity} >= 0`),
    check('uniform_loans_lost_non_negative', sql`${table.lostQuantity} >= 0`),
    check(
      'uniform_loans_counters_within_quantity',
      sql`${table.returnedQuantity} + ${table.lostQuantity} <= ${table.quantity}`,
    ),
    check(
      'uniform_loans_closed_when_settled',
      sql`(${table.closedAt} is not null) = (${table.returnedQuantity} + ${table.lostQuantity} = ${table.quantity})`,
    ),
  ],
);

/**
 * Append-only stock ledger (M8-D17). Enforced at the database level by triggers installed in
 * migration 0012 that raise on UPDATE, DELETE, and TRUNCATE.
 */
export const stockMovements = pgTable(
  'stock_movements',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    variantId: uuid('variant_id')
      .notNull()
      .references(() => inventoryVariants.id),
    kind: stockMovementKindEnum('kind').notNull(),
    reason: stockMovementReasonEnum('reason').notNull(),
    delta: integer('delta').notNull(),
    quantityAfter: integer('quantity_after').notNull(),
    note: varchar('note', { length: 200 }),
    loanId: uuid('loan_id').references(() => uniformLoans.id),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('stock_movements_variant_created_idx').on(table.variantId, table.createdAt),
    index('stock_movements_created_at_idx').on(table.createdAt),
    check(
      'stock_movements_delta_matches_kind',
      sql`(${table.kind} in ('in', 'return') and ${table.delta} > 0)
        or (${table.kind} = 'out' and ${table.delta} < 0)
        or (${table.kind} = 'adjustment' and ${table.delta} <> 0)`,
    ),
    check('stock_movements_quantity_after_non_negative', sql`${table.quantityAfter} >= 0`),
    check(
      'stock_movements_correction_requires_note',
      sql`${table.reason} <> 'correction' or (${table.note} is not null and length(btrim(${table.note})) > 0)`,
    ),
    check(
      'stock_movements_kind_reason_pair',
      sql`(${table.kind} = 'in' and ${table.reason} in ('purchase', 'donation', 'initial_count', 'other'))
        or (${table.kind} = 'out' and ${table.reason} in ('used', 'damaged', 'lost', 'other', 'delivery'))
        or (${table.kind} = 'return' and ${table.reason} = 'loan_return')
        or (${table.kind} = 'adjustment' and ${table.reason} = 'correction')`,
    ),
  ],
);
