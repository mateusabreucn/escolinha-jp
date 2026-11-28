import { eq } from 'drizzle-orm';
import type { Db } from '../../db/client.js';
import { files } from '../../db/schema/index.js';

/** What a service can pass as `tx`: the database or a transaction opened with `db.transaction`. */
export type FilesExecutor = Pick<Db, 'insert'>;

export type FileRow = typeof files.$inferSelect;
export type NewFileRow = typeof files.$inferInsert;

export async function insertFile(tx: FilesExecutor, values: NewFileRow): Promise<FileRow> {
  const [row] = await tx.insert(files).values(values).returning();
  if (!row) throw new Error('files insert returned nothing');
  return row;
}

export async function findFileById(db: Pick<Db, 'select'>, id: string): Promise<FileRow | null> {
  const [row] = await db.select().from(files).where(eq(files.id, id)).limit(1);
  return row ?? null;
}
