import {
  and,
  asc,
  count,
  desc,
  eq,
  ilike,
  inArray,
  isNull,
  or,
  sql,
  type AnyColumn,
  type SQL,
} from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import {
  documentTypes,
  enrollmentFiles,
  enrollmentProtocolSeq,
  enrollments,
  files,
  modalities,
} from '../../db/schema/index.js';
import type { DbExecutor, DbTransaction } from '../auth/auth.repository.js';

export type EnrollmentRow = typeof enrollments.$inferSelect;
export type EnrollmentStatus = EnrollmentRow['status'];

/** Statuses an enrollment can still be edited, reviewed or decided in. */
export const OPEN_STATUSES: EnrollmentStatus[] = ['pending', 'in_review'];

// Public form options. Catalog rows are read here because the catalogs service only answers a
// session, and the public form has none.

export interface ModalityOption {
  id: string;
  name: string;
  parentId: string | null;
}

/** Active modalities whose parent (if any) is active too, by name. */
export async function activeModalities(db: DbExecutor): Promise<ModalityOption[]> {
  const parent = alias(modalities, 'parent');
  return db
    .select({ id: modalities.id, name: modalities.name, parentId: modalities.parentId })
    .from(modalities)
    .leftJoin(parent, eq(parent.id, modalities.parentId))
    .where(
      and(eq(modalities.active, true), or(isNull(modalities.parentId), eq(parent.active, true))),
    )
    .orderBy(asc(modalities.name), asc(modalities.id));
}

/** Active document types with the `enrollment` requirement, by name (M4-D3). */
export async function activeEnrollmentDocumentTypes(
  db: DbExecutor,
): Promise<{ id: string; name: string; minorsOnly: boolean }[]> {
  return db
    .select({
      id: documentTypes.id,
      name: documentTypes.name,
      minorsOnly: documentTypes.minorsOnly,
    })
    .from(documentTypes)
    .where(and(eq(documentTypes.active, true), eq(documentTypes.requirement, 'enrollment')))
    .orderBy(asc(documentTypes.name), asc(documentTypes.id));
}

// Submission

/** The next number of the protocol sequence (M4-D13). */
export async function nextProtocolNumber(tx: DbTransaction): Promise<number> {
  const result = await tx.execute<{ n: string }>(
    sql`select nextval(${enrollmentProtocolSeq.seqName}::regclass) as n`,
  );
  const value = Number(result[0]?.n);
  if (!Number.isInteger(value)) throw new Error('enrollment_protocol_seq returned nothing');
  return value;
}

export async function insertEnrollment(
  tx: DbTransaction,
  values: typeof enrollments.$inferInsert,
): Promise<EnrollmentRow> {
  const [row] = await tx.insert(enrollments).values(values).returning();
  if (!row) throw new Error('enrollments insert returned nothing');
  return row;
}

export async function linkEnrollmentFile(
  tx: DbTransaction,
  values: typeof enrollmentFiles.$inferInsert,
): Promise<void> {
  await tx.insert(enrollmentFiles).values(values);
}

// Queue

/** SQL text of the athlete's CPF in the snapshot. */
const athleteCpf = (formData: AnyColumn) => sql<string>`(${formData}->'athlete'->>'cpf')`;
const athleteName = sql<string>`(${enrollments.formData}->'athlete'->>'fullName')`;

/**
 * M4-D12: the athlete's CPF matches another open enrollment, or a person already registered.
 * Static SQL with explicit aliases (Drizzle drops the table name from columns in a one-table
 * select, which would make `id` ambiguous here); it reads the outer row as `enrollments`.
 */
const possibleDuplicate = sql<boolean>`(
  exists (
    select 1 from enrollments as other
    where other.id <> enrollments.id
      and other.status in ('pending', 'in_review')
      and other.form_data->'athlete'->>'cpf' = enrollments.form_data->'athlete'->>'cpf'
  )
  or exists (
    select 1 from people as known
    where known.cpf = enrollments.form_data->'athlete'->>'cpf' and known.deleted_at is null
  )
)`;

/** `%`, `_` and `\` typed in a search match themselves, not as LIKE wildcards. */
function containsPattern(text: string): string {
  return `%${text.replace(/[\\%_]/g, (character) => `\\${character}`)}%`;
}

export interface EnrollmentListFilter {
  status?: EnrollmentStatus | undefined;
  search?: string | undefined;
  limit: number;
  offset: number;
}

export interface EnrollmentSummaryRow {
  id: string;
  protocol: string;
  status: EnrollmentStatus;
  submittedAt: Date;
  athleteName: string;
  possibleDuplicate: boolean;
}

export async function listEnrollments(
  db: DbExecutor,
  filter: EnrollmentListFilter,
): Promise<{ rows: EnrollmentSummaryRow[]; total: number }> {
  const conditions: SQL[] = [];
  if (filter.status) conditions.push(eq(enrollments.status, filter.status));
  if (filter.search) {
    const pattern = containsPattern(filter.search);
    const matches: SQL[] = [ilike(athleteName, pattern), ilike(enrollments.protocol, pattern)];
    // A CPF typed with punctuation: only digits and separators, at least one digit.
    const digits = filter.search.replace(/\D/g, '');
    if (digits !== '' && /^[\d\s.-]+$/.test(filter.search)) {
      matches.push(sql`${athleteCpf(enrollments.formData)} like ${`%${digits}%`}`);
    }
    const match = or(...matches);
    if (match) conditions.push(match);
  }
  const where = conditions.length > 0 ? and(...conditions) : undefined;

  const [totals] = await db.select({ total: count() }).from(enrollments).where(where);
  const rows = await db
    .select({
      id: enrollments.id,
      protocol: enrollments.protocol,
      status: enrollments.status,
      submittedAt: enrollments.submittedAt,
      athleteName,
      possibleDuplicate,
    })
    .from(enrollments)
    .where(where)
    .orderBy(desc(enrollments.submittedAt), desc(enrollments.protocol))
    .limit(filter.limit)
    .offset(filter.offset);
  return { rows, total: totals?.total ?? 0 };
}

export async function findEnrollment(
  db: DbExecutor,
  id: string,
): Promise<(EnrollmentRow & { possibleDuplicate: boolean }) | undefined> {
  const [row] = await db
    .select({ enrollment: enrollments, possibleDuplicate })
    .from(enrollments)
    .where(eq(enrollments.id, id));
  return row && { ...row.enrollment, possibleDuplicate: row.possibleDuplicate };
}

/** The row, locked until the transaction ends, so two decisions on it run one after the other. */
export async function lockEnrollment(
  tx: DbTransaction,
  id: string,
): Promise<EnrollmentRow | undefined> {
  const [row] = await tx.select().from(enrollments).where(eq(enrollments.id, id)).for('update');
  return row;
}

export async function updateEnrollment(
  tx: DbTransaction,
  id: string,
  values: Partial<typeof enrollments.$inferInsert>,
): Promise<void> {
  await tx.update(enrollments).set(values).where(eq(enrollments.id, id));
}

export interface EnrollmentFileRow {
  id: string;
  documentTypeId: string;
  documentTypeName: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
}

export async function listEnrollmentFiles(
  db: DbExecutor,
  enrollmentId: string,
): Promise<EnrollmentFileRow[]> {
  return db
    .select({
      id: files.id,
      documentTypeId: enrollmentFiles.documentTypeId,
      documentTypeName: documentTypes.name,
      originalName: files.originalName,
      mimeType: files.mimeType,
      sizeBytes: files.sizeBytes,
    })
    .from(enrollmentFiles)
    .innerJoin(files, eq(files.id, enrollmentFiles.fileId))
    .innerJoin(documentTypes, eq(documentTypes.id, enrollmentFiles.documentTypeId))
    .where(eq(enrollmentFiles.enrollmentId, enrollmentId))
    .orderBy(asc(enrollmentFiles.createdAt), asc(files.id));
}

/** The file is linked to this enrollment in `enrollment_files` (M4-D21): what allows a download. */
export async function isEnrollmentFile(
  db: DbExecutor,
  enrollmentId: string,
  fileId: string,
): Promise<boolean> {
  const [row] = await db
    .select({ id: enrollmentFiles.id })
    .from(enrollmentFiles)
    .where(and(eq(enrollmentFiles.enrollmentId, enrollmentId), eq(enrollmentFiles.fileId, fileId)))
    .limit(1);
  return row !== undefined;
}

/** The given ids that are active enrollment document types. */
export async function activeEnrollmentTypeIds(db: DbExecutor, ids: string[]): Promise<Set<string>> {
  if (ids.length === 0) return new Set();
  const rows = await db
    .select({ id: documentTypes.id })
    .from(documentTypes)
    .where(
      and(
        inArray(documentTypes.id, ids),
        eq(documentTypes.active, true),
        eq(documentTypes.requirement, 'enrollment'),
      ),
    );
  return new Set(rows.map((row) => row.id));
}
