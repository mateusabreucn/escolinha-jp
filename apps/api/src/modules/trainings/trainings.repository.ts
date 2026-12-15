import { and, asc, eq, ilike, inArray, sql, type SQL } from 'drizzle-orm';
import { DrizzleQueryError } from 'drizzle-orm/errors';
import {
  coaches,
  disciplines,
  files,
  people,
  trainingAssignments,
  trainingBlocks,
  trainingFeedbacks,
  trainingItems,
  trainings,
  userRoles,
  users,
} from '../../db/schema/index.js';
import type { DbExecutor, DbTransaction } from '../auth/auth.repository.js';

export type TrainingRow = typeof trainings.$inferSelect;
export type BlockRow = typeof trainingBlocks.$inferSelect;
export type ItemRow = typeof trainingItems.$inferSelect;
type Mode = TrainingRow['mode'];

/** A training with its owner (the user behind `coach_id`) and its usage flags. */
export interface TrainingRecord {
  row: TrainingRow;
  ownerUserId: string;
  ownerName: string;
  inUse: boolean;
  pdf: { name: string; sizeBytes: number } | null;
}

/** `%`, `_` and `\` typed in a search match themselves, not as LIKE wildcards. */
function containsPattern(text: string): string {
  return `%${text.replace(/[\\%_]/g, (character) => `\\${character}`)}%`;
}

const inUseSql = sql<boolean>`exists (
  select 1 from ${trainingAssignments} where ${trainingAssignments.trainingId} = ${trainings.id}
)`;

// Owners

/** The caller's coach profile id, when they hold the coach role now (M5-D4). */
export async function coachIdOfUser(db: DbExecutor, userId: string): Promise<string | null> {
  const [row] = await db
    .select({ id: coaches.id })
    .from(coaches)
    .where(
      and(
        eq(coaches.userId, userId),
        sql`exists (
          select 1 from ${userRoles}
          where ${userRoles.userId} = ${coaches.userId} and ${userRoles.role} = 'coach'
        )`,
      ),
    );
  return row?.id ?? null;
}

// Reading

function selectRecords(db: DbExecutor) {
  return db
    .select({
      row: trainings,
      ownerUserId: coaches.userId,
      ownerName: people.fullName,
      inUse: inUseSql,
      pdfName: files.originalName,
      pdfSize: files.sizeBytes,
    })
    .from(trainings)
    .innerJoin(coaches, eq(coaches.id, trainings.coachId))
    .innerJoin(users, eq(users.id, coaches.userId))
    .innerJoin(people, eq(people.id, users.personId))
    .leftJoin(files, eq(files.id, trainings.pdfFileId));
}

type SelectedRecord = Awaited<ReturnType<ReturnType<typeof selectRecords>['where']>>[number];

function recordOf(selected: SelectedRecord): TrainingRecord {
  return {
    row: selected.row,
    ownerUserId: selected.ownerUserId,
    ownerName: selected.ownerName,
    inUse: selected.inUse,
    pdf:
      selected.pdfName === null || selected.pdfSize === null
        ? null
        : { name: selected.pdfName, sizeBytes: selected.pdfSize },
  };
}

export async function findTraining(
  db: DbExecutor,
  id: string,
): Promise<TrainingRecord | undefined> {
  const [selected] = await selectRecords(db).where(eq(trainings.id, id));
  return selected ? recordOf(selected) : undefined;
}

/** The library, by title. */
export async function listTrainings(
  db: DbExecutor,
  filters: { search?: string | undefined; coachId?: string | undefined },
): Promise<TrainingRecord[]> {
  const conditions: SQL[] = [];
  if (filters.search) conditions.push(ilike(trainings.title, containsPattern(filters.search)));
  if (filters.coachId) conditions.push(eq(trainings.coachId, filters.coachId));
  const rows = await selectRecords(db)
    .where(conditions.length > 0 ? and(...conditions) : undefined)
    .orderBy(asc(trainings.title), asc(trainings.id));
  return rows.map(recordOf);
}

/**
 * Locks the training row for a content change, a delete or a PDF upload. Inserting an assignment
 * (its foreign key takes a key-share lock on this row) waits for the lock, and so must any
 * feedback write that wants the content to stay put (M5-D6).
 */
export async function lockTraining(tx: DbTransaction, id: string): Promise<boolean> {
  const [row] = await tx
    .select({ id: trainings.id })
    .from(trainings)
    .where(eq(trainings.id, id))
    .for('update');
  return row !== undefined;
}

/**
 * Share-locks the training row for a write that reads it to copy it or to point an assignment at
 * it (DEV-183). A content replace or a delete holds the row `FOR UPDATE`, so this waits for it
 * and then reads what it committed: the whole new content, or no row at all (false).
 */
export async function shareLockTraining(tx: DbTransaction, id: string): Promise<boolean> {
  const [row] = await tx
    .select({ id: trainings.id })
    .from(trainings)
    .where(eq(trainings.id, id))
    .for('share');
  return row !== undefined;
}

/** Any feedback on any assignment of the training: the content is locked (M5-D6). */
export async function hasFeedback(db: DbExecutor, trainingId: string): Promise<boolean> {
  const [row] = await db
    .select({ id: trainingFeedbacks.id })
    .from(trainingFeedbacks)
    .innerJoin(trainingAssignments, eq(trainingAssignments.id, trainingFeedbacks.assignmentId))
    .where(eq(trainingAssignments.trainingId, trainingId))
    .limit(1);
  return row !== undefined;
}

export async function hasAssignments(db: DbExecutor, trainingId: string): Promise<boolean> {
  const [row] = await db
    .select({ id: trainingAssignments.id })
    .from(trainingAssignments)
    .where(eq(trainingAssignments.trainingId, trainingId))
    .limit(1);
  return row !== undefined;
}

/** Blocks by position, each with its items by position. */
export async function contentOf(
  db: DbExecutor,
  trainingId: string,
): Promise<(BlockRow & { items: ItemRow[] })[]> {
  const blocks = await db
    .select()
    .from(trainingBlocks)
    .where(eq(trainingBlocks.trainingId, trainingId))
    .orderBy(asc(trainingBlocks.position));
  if (blocks.length === 0) return [];
  const items = await db
    .select()
    .from(trainingItems)
    .where(
      inArray(
        trainingItems.blockId,
        blocks.map((block) => block.id),
      ),
    )
    .orderBy(asc(trainingItems.position));
  return blocks.map((block) => ({
    ...block,
    items: items.filter((item) => item.blockId === block.id),
  }));
}

// Writing

export interface TrainingValues {
  title: string;
  goal: string | null;
  notes: string | null;
  mode: Mode;
}

export async function insertTraining(
  tx: DbTransaction,
  values: TrainingValues & {
    coachId: string;
    pdfFileId?: string | null;
    sourceTrainingId?: string | null;
  },
): Promise<TrainingRow> {
  const [row] = await tx.insert(trainings).values(values).returning();
  if (!row) throw new Error('training insert returned nothing');
  return row;
}

export async function updateTraining(
  tx: DbTransaction,
  id: string,
  values: Partial<TrainingValues & { pdfFileId: string }>,
): Promise<void> {
  await tx.update(trainings).set(values).where(eq(trainings.id, id));
}

/** The content to insert: blocks and items without ids. */
export interface ContentInput {
  blocks: {
    kind: BlockRow['kind'];
    position: number;
    items: Omit<ItemRow, 'id' | 'blockId'>[];
  }[];
}

async function deleteContent(tx: DbTransaction, trainingId: string): Promise<void> {
  const blockIds = tx
    .select({ id: trainingBlocks.id })
    .from(trainingBlocks)
    .where(eq(trainingBlocks.trainingId, trainingId));
  await tx.delete(trainingItems).where(inArray(trainingItems.blockId, blockIds));
  await tx.delete(trainingBlocks).where(eq(trainingBlocks.trainingId, trainingId));
}

/** Inserts blocks and items for a training that has none. */
export async function insertContent(
  tx: DbTransaction,
  trainingId: string,
  content: ContentInput,
): Promise<void> {
  if (content.blocks.length === 0) return;
  const blocks = await tx
    .insert(trainingBlocks)
    .values(content.blocks.map(({ kind, position }) => ({ trainingId, kind, position })))
    .returning({ id: trainingBlocks.id, position: trainingBlocks.position });
  const blockIdAt = new Map(blocks.map((block) => [block.position, block.id]));
  const items = content.blocks.flatMap((block) =>
    block.items.map((item) => ({ ...item, blockId: blockIdAt.get(block.position) as string })),
  );
  if (items.length > 0) await tx.insert(trainingItems).values(items);
}

/**
 * Full replace (M5-D6): every old item and block is deleted before the new ones are inserted, in
 * the caller's transaction, so the unique positions never clash with a row on its way out.
 */
export async function replaceContent(
  tx: DbTransaction,
  trainingId: string,
  content: ContentInput,
): Promise<void> {
  await deleteContent(tx, trainingId);
  await insertContent(tx, trainingId, content);
}

/**
 * Deletes a training with no assignments (M5-D19): its content, then the row. Copies made from it
 * lose their `source_training_id` (no cascades in the schema); their ids are answered, for the
 * audit log (DEV-183). The PDF's file row stays, as copies may still point to it.
 */
export async function deleteTraining(tx: DbTransaction, trainingId: string): Promise<string[]> {
  await deleteContent(tx, trainingId);
  const unlinked = await tx
    .update(trainings)
    .set({ sourceTrainingId: null })
    .where(eq(trainings.sourceTrainingId, trainingId))
    .returning({ id: trainings.id });
  await tx.delete(trainings).where(eq(trainings.id, trainingId));
  return unlinked.map((copy) => copy.id).sort();
}

// Record disciplines of items (M7-D20, D21)

/** What decides whether an item may count for a discipline. */
export type LinkDiscipline = Pick<
  typeof disciplines.$inferSelect,
  'id' | 'active' | 'kind' | 'measurement'
>;

/**
 * The disciplines, locked `FOR SHARE` in id order (after the training), so a change of their
 * measurement or kind in flight is waited for before an item is linked to them.
 */
export async function lockLinkDisciplines(
  tx: DbTransaction,
  ids: readonly string[],
): Promise<Map<string, LinkDiscipline>> {
  if (ids.length === 0) return new Map();
  const rows = await tx
    .select({
      id: disciplines.id,
      active: disciplines.active,
      kind: disciplines.kind,
      measurement: disciplines.measurement,
    })
    .from(disciplines)
    .where(inArray(disciplines.id, [...ids]))
    .orderBy(asc(disciplines.id))
    .for('share');
  return new Map(rows.map((row) => [row.id, row]));
}

/** The item when it belongs to the training, locked `FOR UPDATE`. */
export async function lockItemOfTraining(
  tx: DbTransaction,
  trainingId: string,
  itemId: string,
): Promise<ItemRow | undefined> {
  const [row] = await tx
    .select({ item: trainingItems })
    .from(trainingItems)
    .innerJoin(trainingBlocks, eq(trainingBlocks.id, trainingItems.blockId))
    .where(and(eq(trainingItems.id, itemId), eq(trainingBlocks.trainingId, trainingId)))
    .for('update', { of: trainingItems });
  return row?.item;
}

export async function setItemDiscipline(
  tx: DbTransaction,
  itemId: string,
  disciplineId: string | null,
): Promise<void> {
  await tx.update(trainingItems).set({ disciplineId }).where(eq(trainingItems.id, itemId));
}

/** A Postgres foreign key violation (a result pointing at an item about to be deleted). */
export function isForeignKeyViolation(error: unknown): boolean {
  const cause = error instanceof DrizzleQueryError ? error.cause : error;
  return (cause as { code?: unknown } | undefined)?.code === '23503';
}
