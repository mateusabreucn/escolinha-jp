import type { Sex } from '@escolinha/shared';
import { and, asc, eq, getTableColumns, isNull, ne, sql, type SQL } from 'drizzle-orm';
import {
  athletes,
  categories,
  categoryDisciplines,
  competitionResults,
  disciplines,
  documentTypes,
  inventoryCategories,
  locations,
  modalities,
  people,
  personalMarks,
  technicalLevels,
  trainingItems,
} from '../../db/schema/index.js';
import type { DbExecutor, DbTransaction } from '../auth/auth.repository.js';

/** The seven catalogs. Every one has a uuid `id` and an `active` flag. */
export type CatalogTable =
  | typeof categories
  | typeof technicalLevels
  | typeof modalities
  | typeof disciplines
  | typeof documentTypes
  | typeof locations
  | typeof inventoryCategories;

export type CategoryRow = typeof categories.$inferSelect;
export type DisciplineRow = typeof disciplines.$inferSelect;
export type ModalityRow = typeof modalities.$inferSelect;

/** One writer at a time per catalog: overlap and parent checks read, then write. */
export async function lockCatalog(tx: DbTransaction, entity: string): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`escolinha.catalogs.${entity}`}))`);
}

export type CatalogRow = CatalogTable['$inferSelect'];
export type CatalogValues = CatalogTable['$inferInsert'];

export async function listRows(
  db: DbExecutor,
  table: CatalogTable,
  order: SQL[],
  includeInactive: boolean,
): Promise<CatalogRow[]> {
  const rows = db.select().from(table);
  const filtered = includeInactive ? rows : rows.where(eq(table.active, true));
  return await filtered.orderBy(...order, asc(table.id));
}

export async function findRow(
  tx: DbTransaction,
  table: CatalogTable,
  id: string,
): Promise<CatalogRow | undefined> {
  const [row] = await tx.select().from(table).where(eq(table.id, id));
  return row;
}

export async function insertRow(
  tx: DbTransaction,
  table: CatalogTable,
  values: CatalogValues,
): Promise<CatalogRow> {
  const [row] = await tx.insert(table).values(values).returning();
  if (!row) throw new Error('catalog insert returned nothing');
  return row;
}

export async function updateRow(
  tx: DbTransaction,
  table: CatalogTable,
  id: string,
  values: Partial<CatalogValues>,
): Promise<CatalogRow> {
  const [row] = await tx.update(table).set(values).where(eq(table.id, id)).returning();
  if (!row) throw new Error('catalog update returned nothing');
  return row;
}

/** One past the highest `position`, so a new row goes last. */
export async function nextPosition(
  tx: DbTransaction,
  table: typeof categories | typeof technicalLevels,
): Promise<number> {
  const [row] = await tx
    .select({ next: sql<number>`coalesce(max(${table.position}), 0) + 1` })
    .from(table as typeof categories);
  return Number(row?.next ?? 1);
}

/** One past the highest `sort_order` in `inventory_categories`, so a new row goes last. */
export async function nextInventoryCategorySortOrder(tx: DbTransaction): Promise<number> {
  const [row] = await tx
    .select({ next: sql<number>`coalesce(max(${inventoryCategories.sortOrder}), 0) + 1` })
    .from(inventoryCategories);
  return Number(row?.next ?? 1);
}

/** Whether an inventory category with `name` already exists (excluding `exceptId` when given). */
export async function inventoryCategoryNameExists(
  tx: DbTransaction,
  name: string,
  exceptId: string | null = null,
): Promise<boolean> {
  const condition =
    exceptId === null
      ? eq(inventoryCategories.name, name)
      : and(eq(inventoryCategories.name, name), ne(inventoryCategories.id, exceptId));
  const [row] = await tx
    .select({ id: inventoryCategories.id })
    .from(inventoryCategories)
    .where(condition)
    .limit(1);
  return row !== undefined;
}

/** Active categories other than `exceptId` (all of them when null). */
export async function activeCategories(
  tx: DbTransaction,
  exceptId: string | null,
): Promise<CategoryRow[]> {
  return tx
    .select()
    .from(categories)
    .where(
      exceptId === null
        ? eq(categories.active, true)
        : and(eq(categories.active, true), ne(categories.id, exceptId)),
    );
}

export interface AgeRange {
  ageMin: number | null;
  ageMax: number | null;
}

/** SQL: the athlete's birth year puts their age in `referenceYear` inside the range (CBAt). */
function birthYearInRange(referenceYear: number, { ageMin, ageMax }: AgeRange): SQL {
  const birthYear = sql`extract(year from ${people.birthDate})::int`;
  return sql`(
    (${ageMin}::int is null or ${birthYear} <= ${referenceYear}::int - ${ageMin}::int)
    and (${ageMax}::int is null or ${birthYear} >= ${referenceYear}::int - ${ageMax}::int)
  )`;
}

/** Active athletes (with a birth date) matching `condition`, which reads `people.birth_date`. */
async function countActiveAthletes(tx: DbTransaction, condition: SQL): Promise<number> {
  const [row] = await tx
    .select({ n: sql<number>`count(*)::int` })
    .from(athletes)
    .innerJoin(people, eq(people.id, athletes.personId))
    .where(
      and(
        eq(athletes.status, 'active'),
        isNull(people.deletedAt),
        sql`${people.birthDate} is not null`,
        condition,
      ),
    );
  return row?.n ?? 0;
}

/**
 * Active athletes whose category changes when a category's range goes from `before` to `after`:
 * the ones inside exactly one of the two ranges. The age in the year is the reference year minus
 * the birth year (CBAt, M4-D14), so each range turns into a window of birth years.
 */
export function countAthletesChangingCategory(
  tx: DbTransaction,
  referenceYear: number,
  before: AgeRange,
  after: AgeRange,
): Promise<number> {
  return countActiveAthletes(
    tx,
    sql`${birthYearInRange(referenceYear, before)} <> ${birthYearInRange(referenceYear, after)}`,
  );
}

/** Active athletes currently inside the range, same counting as a range change. */
export function countAthletesInRange(
  tx: DbTransaction,
  referenceYear: number,
  range: AgeRange,
): Promise<number> {
  return countActiveAthletes(tx, birthYearInRange(referenceYear, range));
}

export async function hasChildModalities(tx: DbTransaction, modalityId: string): Promise<boolean> {
  const [row] = await tx
    .select({ id: modalities.id })
    .from(modalities)
    .where(eq(modalities.parentId, modalityId))
    .limit(1);
  return row !== undefined;
}

export async function findModality(
  tx: DbTransaction,
  modalityId: string,
): Promise<ModalityRow | undefined> {
  const [row] = await tx.select().from(modalities).where(eq(modalities.id, modalityId));
  return row;
}

/** The active disciplines the CBAt programme lists for a category and sex. */
export function programmeDisciplines(
  db: DbExecutor,
  categoryId: string,
  sex: Sex,
): Promise<DisciplineRow[]> {
  return db
    .select(getTableColumns(disciplines))
    .from(categoryDisciplines)
    .innerJoin(disciplines, eq(disciplines.id, categoryDisciplines.disciplineId))
    .where(
      and(
        eq(categoryDisciplines.categoryId, categoryId),
        eq(categoryDisciplines.sex, sex),
        eq(disciplines.active, true),
      ),
    )
    .orderBy(asc(disciplines.name), asc(disciplines.id));
}

/**
 * Locks the discipline against new references until the transaction ends. A row pointing at it
 * takes a key share lock, which `for update` waits for (a plain column update would not).
 */
export async function lockDisciplineRow(tx: DbTransaction, disciplineId: string): Promise<void> {
  await tx
    .select({ id: disciplines.id })
    .from(disciplines)
    .where(eq(disciplines.id, disciplineId))
    .for('update');
}

/**
 * Whether marks are stored against the discipline: competition results, personal marks or training
 * items. Programme rows, competition entries and highlights hold no value, so they do not count.
 */
export async function disciplineHasMarks(
  tx: DbTransaction,
  disciplineId: string,
): Promise<boolean> {
  const [row] = await tx.execute(sql`select
    exists (select 1 from ${competitionResults}
            where ${competitionResults.disciplineId} = ${disciplineId})
    or exists (select 1 from ${personalMarks}
               where ${personalMarks.disciplineId} = ${disciplineId})
    or exists (select 1 from ${trainingItems}
               where ${trainingItems.disciplineId} = ${disciplineId}) as used`);
  return row?.used === true;
}
