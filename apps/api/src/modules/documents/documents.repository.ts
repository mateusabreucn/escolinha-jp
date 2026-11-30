import {
  aliasedTable,
  and,
  asc,
  count,
  desc,
  eq,
  exists,
  gt,
  inArray,
  isNull,
  notExists,
  or,
} from 'drizzle-orm';
import {
  athleteDocuments,
  athleteGuardians,
  athletes,
  documentTypes,
  files,
  people,
  users,
} from '../../db/schema/index.js';
import type { DbExecutor, DbTransaction } from '../auth/auth.repository.js';

export type DocumentTypeRow = typeof documentTypes.$inferSelect;
export type DocumentStatus = (typeof athleteDocuments.$inferSelect)['status'];

/** One `athlete_documents` row with what the folder shows of its file. */
export interface DocumentVersionRow {
  id: string;
  athleteId: string;
  documentTypeId: string;
  fileId: string;
  enrollmentId: string | null;
  version: number;
  status: DocumentStatus;
  expiresAt: string | null;
  createdAt: Date;
  reviewedAt: Date | null;
  reviewNote: string | null;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
}

const versionColumns = {
  id: athleteDocuments.id,
  athleteId: athleteDocuments.athleteId,
  documentTypeId: athleteDocuments.documentTypeId,
  fileId: athleteDocuments.fileId,
  enrollmentId: athleteDocuments.enrollmentId,
  version: athleteDocuments.version,
  status: athleteDocuments.status,
  expiresAt: athleteDocuments.expiresAt,
  createdAt: athleteDocuments.createdAt,
  reviewedAt: athleteDocuments.reviewedAt,
  reviewNote: athleteDocuments.reviewNote,
  originalName: files.originalName,
  mimeType: files.mimeType,
  sizeBytes: files.sizeBytes,
};

/** Every document type, active or not; the service decides which ones apply. */
export async function listDocumentTypes(db: DbExecutor): Promise<DocumentTypeRow[]> {
  return db.select().from(documentTypes);
}

export async function findDocumentType(
  db: DbExecutor,
  id: string,
): Promise<DocumentTypeRow | undefined> {
  const [row] = await db.select().from(documentTypes).where(eq(documentTypes.id, id));
  return row;
}

/** Every version of every type in the athlete's folder, newest version first. */
export async function listAthleteVersions(
  db: DbExecutor,
  athleteId: string,
): Promise<DocumentVersionRow[]> {
  return db
    .select(versionColumns)
    .from(athleteDocuments)
    .innerJoin(files, eq(files.id, athleteDocuments.fileId))
    .where(eq(athleteDocuments.athleteId, athleteId))
    .orderBy(asc(athleteDocuments.documentTypeId), desc(athleteDocuments.version));
}

export async function findVersion(
  db: DbExecutor,
  id: string,
): Promise<DocumentVersionRow | undefined> {
  const [row] = await db
    .select(versionColumns)
    .from(athleteDocuments)
    .innerJoin(files, eq(files.id, athleteDocuments.fileId))
    .where(eq(athleteDocuments.id, id));
  return row;
}

/** The highest version of this type for this athlete, 0 when there is none. */
export async function latestVersionNumber(
  db: DbExecutor,
  athleteId: string,
  documentTypeId: string,
): Promise<number> {
  const [row] = await db
    .select({ version: athleteDocuments.version })
    .from(athleteDocuments)
    .where(
      and(
        eq(athleteDocuments.athleteId, athleteId),
        eq(athleteDocuments.documentTypeId, documentTypeId),
      ),
    )
    .orderBy(desc(athleteDocuments.version))
    .limit(1);
  return row?.version ?? 0;
}

export async function insertVersion(
  tx: DbTransaction,
  values: typeof athleteDocuments.$inferInsert,
): Promise<string> {
  const [row] = await tx
    .insert(athleteDocuments)
    .values(values)
    .returning({ id: athleteDocuments.id });
  if (!row) throw new Error('athlete_documents insert returned nothing');
  return row.id;
}

export type ReviewChanges = Pick<
  typeof athleteDocuments.$inferInsert,
  'status' | 'expiresAt' | 'reviewedBy' | 'reviewedAt' | 'reviewNote'
>;

export async function updateReview(
  tx: DbTransaction,
  id: string,
  changes: ReviewChanges,
): Promise<void> {
  await tx.update(athleteDocuments).set(changes).where(eq(athleteDocuments.id, id));
}

// Review queue

const newer = aliasedTable(athleteDocuments, 'newer');

export interface ReviewQueueRow extends DocumentVersionRow {
  athleteFullName: string;
  registrationNumber: number;
  documentTypeName: string;
}

/** Pending latest versions across every athlete, oldest upload first. */
export async function listReviewQueue(
  db: DbExecutor,
  { page, pageSize }: { page: number; pageSize: number },
): Promise<{ rows: ReviewQueueRow[]; total: number }> {
  // A newer version of the same type for the same athlete: only the latest can be reviewed.
  const superseded = db
    .select({ id: newer.id })
    .from(newer)
    .where(
      and(
        eq(newer.athleteId, athleteDocuments.athleteId),
        eq(newer.documentTypeId, athleteDocuments.documentTypeId),
        gt(newer.version, athleteDocuments.version),
      ),
    );
  const where = and(
    eq(athleteDocuments.status, 'pending'),
    isNull(people.deletedAt),
    notExists(superseded),
  );

  const rows = await db
    .select({
      ...versionColumns,
      athleteFullName: people.fullName,
      registrationNumber: athletes.registrationNumber,
      documentTypeName: documentTypes.name,
    })
    .from(athleteDocuments)
    .innerJoin(files, eq(files.id, athleteDocuments.fileId))
    .innerJoin(athletes, eq(athletes.id, athleteDocuments.athleteId))
    .innerJoin(people, eq(people.id, athletes.personId))
    .innerJoin(documentTypes, eq(documentTypes.id, athleteDocuments.documentTypeId))
    .where(where)
    .orderBy(asc(athleteDocuments.createdAt), asc(athleteDocuments.id))
    .limit(pageSize)
    .offset((page - 1) * pageSize);
  const [totalRow] = await db
    .select({ total: count() })
    .from(athleteDocuments)
    .innerJoin(athletes, eq(athletes.id, athleteDocuments.athleteId))
    .innerJoin(people, eq(people.id, athletes.personId))
    .where(where);
  return { rows, total: totalRow?.total ?? 0 };
}

// Resubmission email (M4-D20)

export interface Recipient {
  email: string;
  fullName: string;
}

/**
 * The logins to tell about a resubmission: the athlete's own and each linked guardian's, once
 * per login. Only logins that can still be used: active or invited, never inactive or deleted.
 */
export async function resubmissionRecipients(
  db: DbExecutor,
  athleteId: string,
): Promise<Recipient[]> {
  const guardianOf = db
    .select({ id: athleteGuardians.guardianPersonId })
    .from(athleteGuardians)
    .where(
      and(
        eq(athleteGuardians.athleteId, athleteId),
        eq(athleteGuardians.guardianPersonId, people.id),
      ),
    );
  const athleteOf = db
    .select({ id: athletes.personId })
    .from(athletes)
    .where(and(eq(athletes.id, athleteId), eq(athletes.personId, people.id)));
  return db
    .selectDistinct({ email: users.email, fullName: people.fullName })
    .from(users)
    .innerJoin(people, eq(people.id, users.personId))
    .where(
      and(
        inArray(users.status, ['active', 'invited']),
        isNull(users.deletedAt),
        isNull(people.deletedAt),
        or(exists(athleteOf), exists(guardianOf)),
      ),
    )
    .orderBy(asc(users.email));
}
