import { and, eq, isNull } from 'drizzle-orm';
import { people } from '../../db/schema/index.js';
import type { DbExecutor, DbTransaction } from '../auth/auth.repository.js';

export interface PersonPhoto {
  photoFileId: string | null;
}

/** The person's photo, or undefined when there is no such person. */
export async function findPersonPhoto(
  db: DbExecutor,
  personId: string,
): Promise<PersonPhoto | undefined> {
  const [row] = await db
    .select({ photoFileId: people.photoFileId })
    .from(people)
    .where(and(eq(people.id, personId), isNull(people.deletedAt)));
  return row;
}

/** As `findPersonPhoto`, with the row locked until the transaction ends. */
export async function lockPersonPhoto(
  tx: DbTransaction,
  personId: string,
): Promise<PersonPhoto | undefined> {
  const [row] = await tx
    .select({ photoFileId: people.photoFileId })
    .from(people)
    .where(and(eq(people.id, personId), isNull(people.deletedAt)))
    .for('update');
  return row;
}

/** Points the person at a new photo, or at none. The previous file row and object stay (M4-D5). */
export async function setPersonPhoto(
  tx: DbTransaction,
  personId: string,
  photoFileId: string | null,
): Promise<void> {
  await tx.update(people).set({ photoFileId }).where(eq(people.id, personId));
}
