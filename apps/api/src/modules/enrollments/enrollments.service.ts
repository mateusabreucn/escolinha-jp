import { Readable } from 'node:stream';
import { can, formatProtocol, type Actor, type EnrollmentForm } from '@escolinha/shared';
import { fileTypeFromBuffer } from 'file-type';
import { z } from 'zod';
import type { Db } from '../../db/client.js';
import { forbidden, HttpError, notFound } from '../../http/errors.js';
import { recordAudit } from '../audit/audit.service.js';
import type { DbTransaction } from '../auth/auth.repository.js';
import type { FilesApi } from '../files/files.plugin.js';
import { isAllowedType, ruleFor, typeNotAllowedMessage } from '../files/files.rules.js';
import { sensitivePaths, snapshotPaths } from './enrollments.audit.js';
import {
  activeEnrollmentDocumentTypes,
  activeEnrollmentTypeIds,
  activeModalities,
  findEnrollment,
  insertEnrollment,
  isEnrollmentFile,
  linkEnrollmentFile,
  listEnrollmentFiles,
  listEnrollments as listEnrollmentRows,
  lockEnrollment,
  nextProtocolNumber,
  OPEN_STATUSES,
  updateEnrollment,
  type EnrollmentRow,
  type EnrollmentStatus,
} from './enrollments.repository.js';
import type {
  enrollmentDetailSchema,
  enrollmentListQuerySchema,
  enrollmentListSchema,
  enrollmentOptionsSchema,
} from './enrollments.schemas.js';

/** What the routes pass about the request: the client IP for the row and the audit entry. */
export interface RequestMeta {
  ip: string | null;
}

/** The module's dependencies, passed from `app.ts` through the routes' plugin options. */
export interface EnrollmentsDeps {
  db: Db;
  files: Pick<FilesApi, 'storeUpload'>;
  now: () => Date;
  /** `enrollmentFormSchema` on the same clock as `now`. */
  formSchema: z.ZodType<EnrollmentForm>;
}

type EnrollmentDetail = z.input<typeof enrollmentDetailSchema>;

const ENTITY = 'enrollments';
const VALIDATION_MESSAGE = 'Dados inválidos. Revise os campos e tente novamente.';

/** The same 400 as any invalid body: a bot learns nothing about which check refused it. */
export const invalidSubmission = () => new HttpError(400, 'validation_failed', VALIDATION_MESSAGE);
const invalidDocumentType = () =>
  new HttpError(400, 'invalid_document_type', 'Tipo de documento inválido. Escolha um da lista.');
const enrollmentNotFound = () => notFound('not_found', 'Inscrição não encontrada.');
const notAwaitingReview = () =>
  new HttpError(409, 'invalid_status', 'Esta inscrição não está mais aguardando análise.');
const alreadyDecided = () =>
  new HttpError(
    409,
    'invalid_status',
    'Esta inscrição já foi decidida e não pode mais ser alterada.',
  );

const SAO_PAULO_YEAR = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Sao_Paulo',
  year: 'numeric',
});

/** The year in Rio Verde at `now`: a submission on 31 December at 22:00 belongs to that year. */
export function localYear(now: Date): number {
  return Number(SAO_PAULO_YEAR.format(now));
}

// Public form

export async function enrollmentOptions(db: Db): Promise<z.input<typeof enrollmentOptionsSchema>> {
  const [modalityRows, documentTypes] = await Promise.all([
    activeModalities(db),
    activeEnrollmentDocumentTypes(db),
  ]);
  const modalities = modalityRows
    .filter((row) => row.parentId === null)
    .map((parent) => ({
      id: parent.id,
      name: parent.name,
      children: modalityRows
        .filter((row) => row.parentId === parent.id)
        .map(({ id, name }) => ({ id, name })),
    }));
  return { modalities, documentTypes };
}

/** One file of a public submission, already read within the limits by the route. */
export interface SubmittedDocument {
  documentTypeId: string;
  filename: string;
  bytes: Buffer;
}

export interface Submission {
  /** The `snapshot` part, parsed from JSON, not yet validated. */
  snapshot: unknown;
  documents: SubmittedDocument[];
}

const documentTypeIdsSchema = z.array(z.uuid());

/**
 * Validates every part, then stores the enrollment, its files and their links in one transaction
 * (M4-D2, D3, D13). Each check runs before anything is written, so a refusal stores nothing: no
 * row, no protocol number, no object. The answer is the same whether or not the CPF or email is
 * already known (M4-D12). Public route: no permission check.
 */
export async function submitEnrollment(
  deps: EnrollmentsDeps,
  submission: Submission,
  meta: RequestMeta,
): Promise<{ protocol: string }> {
  const parsed = deps.formSchema.safeParse(submission.snapshot);
  // Never log or echo the issues: they can quote health or socioeconomic values.
  if (!parsed.success) throw invalidSubmission();
  const form = parsed.data;

  const typeIds = submission.documents.map((document) => document.documentTypeId);
  if (!documentTypeIdsSchema.safeParse(typeIds).success) throw invalidDocumentType();
  const activeTypes = await activeEnrollmentTypeIds(deps.db, [...new Set(typeIds)]);
  if (typeIds.some((id) => !activeTypes.has(id))) throw invalidDocumentType();

  // storeUpload checks the type again, but only after earlier files reached the bucket: checking
  // every file first means a refused submission leaves no object behind.
  const rule = ruleFor('enrollment_document');
  for (const document of submission.documents) {
    const detected = await fileTypeFromBuffer(document.bytes);
    if (!isAllowedType(rule, detected?.mime)) {
      throw new HttpError(400, 'file_type_not_allowed', typeNotAllowedMessage(rule));
    }
  }

  const submittedAt = deps.now();
  return deps.db.transaction(async (tx) => {
    const protocol = formatProtocol(localYear(submittedAt), await nextProtocolNumber(tx));
    const enrollment = await insertEnrollment(tx, {
      protocol,
      status: 'pending',
      formData: form,
      submittedAt,
      submittedIp: meta.ip,
    });
    for (const document of submission.documents) {
      const stored = await deps.files.storeUpload(
        tx,
        { file: Readable.from(document.bytes), filename: document.filename },
        { kind: 'enrollment_document', uploadedBy: null },
      );
      await linkEnrollmentFile(tx, {
        enrollmentId: enrollment.id,
        fileId: stored.id,
        documentTypeId: document.documentTypeId,
      });
    }
    // The snapshot itself stays in the row: the audit entry records the event, not the data.
    await recordAudit(tx, {
      actor: null,
      action: 'enrollment.submit',
      entity: ENTITY,
      entityId: enrollment.id,
      after: { protocol, status: 'pending', documents: submission.documents.length },
      ip: meta.ip,
      sensitiveFields: [],
    });
    return { protocol };
  });
}

// Queue

function toDetail(
  row: EnrollmentRow,
  possibleDuplicate: boolean,
  files: EnrollmentDetail['files'],
): EnrollmentDetail {
  return {
    id: row.id,
    protocol: row.protocol,
    status: row.status,
    submittedAt: row.submittedAt.toISOString(),
    possibleDuplicate,
    formData: row.formData as EnrollmentDetail['formData'],
    reviewedBy: row.reviewedBy,
    reviewedAt: row.reviewedAt?.toISOString() ?? null,
    rejectionReason: row.rejectionReason,
    files,
  };
}

async function detailOf(db: Db, id: string): Promise<EnrollmentDetail> {
  const row = await findEnrollment(db, id);
  if (!row) throw enrollmentNotFound();
  return toDetail(row, row.possibleDuplicate, await listEnrollmentFiles(db, id));
}

export async function listEnrollments(
  db: Db,
  actor: Actor,
  query: z.output<typeof enrollmentListQuerySchema>,
): Promise<z.input<typeof enrollmentListSchema>> {
  if (!can(actor, 'enrollments.list')) throw forbidden();
  const { rows, total } = await listEnrollmentRows(db, {
    status: query.status,
    search: query.search === '' ? undefined : query.search,
    limit: query.pageSize,
    offset: (query.page - 1) * query.pageSize,
  });
  return {
    enrollments: rows.map((row) => ({ ...row, submittedAt: row.submittedAt.toISOString() })),
    page: query.page,
    pageSize: query.pageSize,
    total,
  };
}

export async function getEnrollment(db: Db, actor: Actor, id: string): Promise<EnrollmentDetail> {
  if (!can(actor, 'enrollments.read')) throw forbidden();
  return detailOf(db, id);
}

/**
 * Allows a download only when the file is linked to this enrollment in `enrollment_files`
 * (M4-D21), never from `files.kind`. Another enrollment's file answers 404. The caller streams it.
 */
export async function authorizeEnrollmentFile(
  db: Db,
  actor: Actor,
  enrollmentId: string,
  fileId: string,
): Promise<void> {
  if (!can(actor, 'enrollments.read')) throw forbidden();
  if (!(await isEnrollmentFile(db, enrollmentId, fileId))) {
    throw notFound('not_found', 'Arquivo não encontrado.');
  }
}

/** Locks the enrollment, checks its status and applies `change`, all in one transaction. */
async function transition(
  db: Db,
  id: string,
  allowed: EnrollmentStatus[],
  refusal: () => HttpError,
  change: (tx: DbTransaction, row: EnrollmentRow) => Promise<void>,
): Promise<EnrollmentDetail> {
  await db.transaction(async (tx) => {
    const row = await lockEnrollment(tx, id);
    if (!row) throw enrollmentNotFound();
    if (!allowed.includes(row.status)) throw refusal();
    await change(tx, row);
  });
  return detailOf(db, id);
}

/** Replaces the snapshot while `pending` or `in_review` (M4-D11), audited by field path (M4-D19). */
export function updateEnrollmentSnapshot(
  db: Db,
  actor: Actor,
  id: string,
  form: EnrollmentForm,
  meta: RequestMeta,
): Promise<EnrollmentDetail> {
  if (!can(actor, 'enrollments.update')) return Promise.reject(forbidden());
  return transition(db, id, OPEN_STATUSES, alreadyDecided, async (tx, row) => {
    await updateEnrollment(tx, id, { formData: form });
    const before = snapshotPaths(row.formData);
    const after = snapshotPaths(form);
    await recordAudit(tx, {
      actor,
      action: 'enrollment.update',
      entity: ENTITY,
      entityId: id,
      before,
      after,
      ip: meta.ip,
      sensitiveFields: sensitivePaths(before, after),
    });
  });
}

export function startReview(
  db: Db,
  actor: Actor,
  id: string,
  meta: RequestMeta,
): Promise<EnrollmentDetail> {
  if (!can(actor, 'enrollments.review')) return Promise.reject(forbidden());
  return transition(db, id, ['pending'], notAwaitingReview, async (tx, row) => {
    await updateEnrollment(tx, id, { status: 'in_review' });
    await recordAudit(tx, {
      actor,
      action: 'enrollment.start_review',
      entity: ENTITY,
      entityId: id,
      before: { status: row.status },
      after: { status: 'in_review' },
      ip: meta.ip,
      sensitiveFields: [],
    });
  });
}

/** Rejects from `pending` or `in_review` with a reason. No email to the family (M4-D11). */
export function rejectEnrollment(
  db: Db,
  actor: Actor,
  id: string,
  reason: string,
  meta: RequestMeta,
): Promise<EnrollmentDetail> {
  if (!can(actor, 'enrollments.review')) return Promise.reject(forbidden());
  return transition(db, id, OPEN_STATUSES, alreadyDecided, async (tx, row) => {
    await updateEnrollment(tx, id, {
      status: 'rejected',
      rejectionReason: reason,
      reviewedBy: actor.userId,
      reviewedAt: new Date(),
    });
    await recordAudit(tx, {
      actor,
      action: 'enrollment.reject',
      entity: ENTITY,
      entityId: id,
      before: { status: row.status, rejectionReason: row.rejectionReason },
      after: { status: 'rejected', rejectionReason: reason },
      ip: meta.ip,
      sensitiveFields: [],
    });
  });
}
