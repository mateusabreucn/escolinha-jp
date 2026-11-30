import { Readable } from 'node:stream';
import {
  can,
  DOCUMENT_REQUIREMENTS,
  documentExpiry,
  documentFolderStatus,
  documentTypeApplies,
  isMinorOn,
  type Actor,
} from '@escolinha/shared';
import type { z } from 'zod';
import type { Db } from '../../db/client.js';
import { forbidden, HttpError, notFound, rateLimited } from '../../http/errors.js';
import { authorized, authorizedForUpdate } from '../athletes/athletes.service.js';
import type { AthleteRecord } from '../athletes/athletes.repository.js';
import { recordAudit } from '../audit/audit.service.js';
import type { DbTransaction } from '../auth/auth.repository.js';
import { queueEmail } from '../email/email.service.js';
import { localDay } from '../enrollments/enrollments.service.js';
import type { SubmissionSlots } from '../enrollments/enrollments.upload.js';
import type { FilesApi } from '../files/files.plugin.js';
import { isUniqueViolation } from '../users/users.service.js';
import {
  findDocumentType,
  findVersion,
  insertVersion,
  latestVersionNumber,
  listAthleteVersions,
  listDocumentTypes,
  listReviewQueue,
  resubmissionRecipients,
  updateReview,
  type DocumentTypeRow,
  type DocumentVersionRow,
} from './documents.repository.js';
import type {
  documentFolderSchema,
  documentVersionSchema,
  RequestResubmissionBody,
  reviewQueueQuerySchema,
  reviewQueueSchema,
} from './documents.schemas.js';
import type { DocumentUpload } from './documents.upload.js';

/** What the routes pass about the request: the client IP for the audit entry. */
export interface RequestMeta {
  ip: string | null;
}

/** The module's dependencies, passed from `app.ts` through the routes' plugin options. */
export interface DocumentsDeps {
  db: Db;
  /** The clock for "today in Rio Verde": who is a minor, expiry, review time. */
  now: () => Date;
  /** Checked uploads (M4-D5): documents are stored through it, after this module's `can()`. */
  files: Pick<FilesApi, 'storeUpload'>;
  /** Documents being read and stored right now, across every user. */
  uploadSlots: SubmissionSlots;
}

type DocumentVersion = z.input<typeof documentVersionSchema>;
type DocumentFolder = z.input<typeof documentFolderSchema>;

/** Audited on this entity with the document version's id (as the enrollment approval does). */
const ENTITY = 'athlete_document';

const documentNotFound = () => notFound('document_not_found', 'Documento não encontrado.');
const invalidDocumentType = () =>
  new HttpError(400, 'invalid_document_type', 'Tipo de documento inválido. Escolha um da lista.');
const notLatestVersion = () =>
  new HttpError(
    409,
    'not_latest_version',
    'Só a versão mais recente do documento pode ser analisada.',
  );
const alreadyReviewed = (message: string) => new HttpError(409, 'already_reviewed', message);
const versionConflict = () =>
  new HttpError(
    409,
    'version_conflict',
    'Outro envio deste documento terminou agora. Tente novamente.',
  );

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Under 18 today in Rio Verde (M4-D10); no stored birth date counts as a minor (as M4-D23). */
function isMinorToday(record: AthleteRecord, today: string): boolean {
  const { birthDate } = record.person;
  return birthDate === null || isMinorOn(birthDate, today);
}

function toVersion(row: DocumentVersionRow): DocumentVersion {
  return {
    id: row.id,
    documentTypeId: row.documentTypeId,
    version: row.version,
    status: row.status,
    expiresAt: row.expiresAt,
    originalName: row.originalName,
    mimeType: row.mimeType,
    sizeBytes: row.sizeBytes,
    uploadedAt: row.createdAt.toISOString(),
    fromEnrollment: row.enrollmentId !== null,
    reviewedAt: row.reviewedAt?.toISOString() ?? null,
    reviewNote: row.reviewNote,
  };
}

const requirementOrder = (type: DocumentTypeRow) => DOCUMENT_REQUIREMENTS.indexOf(type.requirement);

// Folder

/**
 * `GET /athletes/:id/documents`: every active type that applies to the athlete today, with the
 * latest version's status and the older versions. Who may not read the folder gets the athlete's
 * 404, so its existence never leaks.
 */
export async function getFolder(
  deps: DocumentsDeps,
  actor: Actor,
  athleteId: string,
): Promise<DocumentFolder> {
  const record = await authorized(deps.db, actor, athleteId, 'documents.read', 'documents.read');
  const today = localDay(deps.now());
  const minor = isMinorToday(record, today);
  const [allTypes, versions] = await Promise.all([
    listDocumentTypes(deps.db),
    listAthleteVersions(deps.db, record.athlete.id),
  ]);
  const byType = new Map<string, DocumentVersionRow[]>();
  for (const row of versions) {
    byType.set(row.documentTypeId, [...(byType.get(row.documentTypeId) ?? []), row]);
  }
  const shown = allTypes
    .filter((type) => documentTypeApplies(type, minor))
    .sort(
      (a, b) => requirementOrder(a) - requirementOrder(b) || a.name.localeCompare(b.name, 'pt-BR'),
    );
  return {
    athleteId: record.athlete.id,
    minor,
    types: shown.map((type) => {
      // Newest version first (the repository's order).
      const [latest, ...older] = byType.get(type.id) ?? [];
      return {
        documentType: {
          id: type.id,
          name: type.name,
          requirement: type.requirement,
          minorsOnly: type.minorsOnly,
          validityMonths: type.validityMonths,
        },
        status: documentFolderStatus(latest ?? null, today),
        current: latest ? toVersion(latest) : null,
        previousVersions: older.map(toVersion),
      };
    }),
  };
}

// Upload

/**
 * `POST /athletes/:id/documents`. The permission is checked before `readDocument` reads a byte of
 * the body, and a slot is taken after it (a 429 never stands in for a 404). The file is then
 * stored through the files module (type from the content, 10 MB, M4-D5) as the next version of
 * its type, `pending`, audited as `document.upload`, in one transaction.
 */
export async function uploadDocument(
  deps: DocumentsDeps,
  actor: Actor,
  athleteId: string,
  readDocument: () => Promise<DocumentUpload>,
  meta: RequestMeta,
): Promise<DocumentVersion> {
  await authorized(deps.db, actor, athleteId, 'documents.upload', 'documents.read');
  if (!deps.uploadSlots.tryAcquire()) throw rateLimited();
  try {
    // Read before the transaction: a slow upload never holds a connection or a row lock.
    const upload = await readDocument();
    return await storeDocument(deps, actor, athleteId, upload, meta);
  } finally {
    deps.uploadSlots.release();
  }
}

async function storeDocument(
  deps: DocumentsDeps,
  actor: Actor,
  athleteId: string,
  upload: DocumentUpload,
  meta: RequestMeta,
): Promise<DocumentVersion> {
  try {
    return await deps.db.transaction(async (tx) => {
      // The athlete row lock makes concurrent uploads for this athlete take versions in turn.
      const record = await authorizedForUpdate(
        tx,
        actor,
        athleteId,
        'documents.upload',
        'documents.read',
      );
      const type = UUID.test(upload.documentTypeId)
        ? await findDocumentType(tx, upload.documentTypeId)
        : undefined;
      if (!type || !documentTypeApplies(type, isMinorToday(record, localDay(deps.now())))) {
        throw invalidDocumentType();
      }
      const stored = await deps.files.storeUpload(
        tx,
        { file: Readable.from(upload.bytes), filename: upload.filename },
        { kind: 'athlete_document', uploadedBy: actor.userId },
      );
      const version = (await latestVersionNumber(tx, record.athlete.id, type.id)) + 1;
      const id = await insertVersion(tx, {
        athleteId: record.athlete.id,
        documentTypeId: type.id,
        fileId: stored.id,
        version,
        status: 'pending',
        uploadedBy: actor.userId,
      });
      await recordAudit(tx, {
        actor,
        action: 'document.upload',
        entity: ENTITY,
        entityId: id,
        after: {
          athleteId: record.athlete.id,
          documentTypeId: type.id,
          fileId: stored.id,
          version,
        },
        ip: meta.ip,
      });
      const row = await findVersion(tx, id);
      if (!row) throw new Error('the inserted document version is gone');
      return toVersion(row);
    });
  } catch (error) {
    // The lock makes this unreachable today; a clean 409 if a future writer skips it.
    if (isUniqueViolation(error)) throw versionConflict();
    throw error;
  }
}

// Download

/**
 * `GET /documents/:id/file`: the file id of a document version, after the folder check on the
 * athlete it belongs to (M4-D21: permission comes from `athlete_documents`, never `files.kind`).
 * An unknown document and one the caller may not see both answer 404 `document_not_found`.
 */
export async function documentFileId(
  deps: DocumentsDeps,
  actor: Actor,
  documentId: string,
): Promise<string> {
  const row = await findVersion(deps.db, documentId);
  if (!row) throw documentNotFound();
  await asDocumentNotFound(
    authorized(deps.db, actor, row.athleteId, 'documents.read', 'documents.read'),
  );
  return row.fileId;
}

/** The athlete's 404 becomes the document's: the caller only named a document. */
async function asDocumentNotFound<T>(check: Promise<T>): Promise<T> {
  try {
    return await check;
  } catch (error) {
    if (error instanceof HttpError && error.statusCode === 404) throw documentNotFound();
    throw error;
  }
}

// Review (management and admin)

/** `GET /documents/review-queue`: latest pending versions across every athlete, oldest first. */
export async function reviewQueue(
  deps: DocumentsDeps,
  actor: Actor,
  query: z.output<typeof reviewQueueQuerySchema>,
): Promise<z.input<typeof reviewQueueSchema>> {
  if (!can(actor, 'documents.review')) throw forbidden();
  const { rows, total } = await listReviewQueue(deps.db, query);
  return {
    documents: rows.map((row) => ({
      ...toVersion(row),
      athlete: {
        id: row.athleteId,
        fullName: row.athleteFullName,
        registrationNumber: row.registrationNumber,
      },
      documentType: { id: row.documentTypeId, name: row.documentTypeName },
    })),
    page: query.page,
    pageSize: query.pageSize,
    total,
  };
}

interface Reviewing {
  tx: DbTransaction;
  row: DocumentVersionRow;
  type: DocumentTypeRow;
  today: string;
  reviewedAt: Date;
}

/**
 * Runs a review in one transaction: the reviewer check first (403 before anything is read, since
 * the review spans every athlete), then the document, the athlete row locked (so no upload adds
 * a newer version meanwhile), the version re-read and checked to be the latest.
 */
async function review(
  deps: DocumentsDeps,
  actor: Actor,
  documentId: string,
  apply: (reviewing: Reviewing) => Promise<void>,
): Promise<DocumentVersion> {
  if (!can(actor, 'documents.review')) throw forbidden();
  return deps.db.transaction(async (tx) => {
    const found = await findVersion(tx, documentId);
    if (!found) throw documentNotFound();
    await asDocumentNotFound(
      authorizedForUpdate(tx, actor, found.athleteId, 'documents.read', 'documents.read'),
    );
    const row = await findVersion(tx, documentId);
    if (!row) throw documentNotFound();
    if ((await latestVersionNumber(tx, row.athleteId, row.documentTypeId)) !== row.version) {
      throw notLatestVersion();
    }
    const type = await findDocumentType(tx, row.documentTypeId);
    if (!type) throw new Error('a document version without its type');
    const now = deps.now();
    await apply({ tx, row, type, today: localDay(now), reviewedAt: now });
    const updated = await findVersion(tx, documentId);
    if (!updated) throw new Error('the reviewed document version is gone');
    return toVersion(updated);
  });
}

/** Fields every review audit entry records, so the entry says which version of what it was. */
const KEY_FIELDS = ['athleteId', 'documentTypeId', 'version'] as const;
const keyValues = (row: DocumentVersionRow) => ({
  athleteId: row.athleteId,
  documentTypeId: row.documentTypeId,
  version: row.version,
});

/**
 * `POST /documents/:id/approve`: a pending latest version becomes `approved`, expiring today in
 * Rio Verde plus the type's validity (none when the type has no validity). Audited as
 * `document.approve`.
 */
export async function approveDocument(
  deps: DocumentsDeps,
  actor: Actor,
  documentId: string,
  meta: RequestMeta,
): Promise<DocumentVersion> {
  return review(deps, actor, documentId, async ({ tx, row, type, today, reviewedAt }) => {
    if (row.status !== 'pending') throw alreadyReviewed('Este documento já foi analisado.');
    const expiresAt = documentExpiry(today, type.validityMonths);
    await updateReview(tx, row.id, {
      status: 'approved',
      expiresAt,
      reviewedBy: actor.userId,
      reviewedAt,
      reviewNote: null,
    });
    await recordAudit(tx, {
      actor,
      action: 'document.approve',
      entity: ENTITY,
      entityId: row.id,
      before: { ...keyValues(row), status: row.status, expiresAt: row.expiresAt },
      after: { ...keyValues(row), status: 'approved', expiresAt },
      ip: meta.ip,
      keyFields: KEY_FIELDS,
    });
  });
}

/**
 * `POST /documents/:id/request-resubmission`: the latest version, pending or approved (a wrong or
 * expired document), becomes `resubmit_requested` with the reviewer's note, and the athlete's and
 * guardians' logins get a `document_resubmission` email naming only the type (M4-D20). Audited as
 * `document.request_resubmission`, the note by name only.
 */
export async function requestResubmission(
  deps: DocumentsDeps,
  actor: Actor,
  documentId: string,
  body: RequestResubmissionBody,
  meta: RequestMeta,
): Promise<DocumentVersion> {
  return review(deps, actor, documentId, async ({ tx, row, type, reviewedAt }) => {
    if (row.status === 'resubmit_requested') {
      throw alreadyReviewed('O reenvio deste documento já foi solicitado.');
    }
    await updateReview(tx, row.id, {
      status: 'resubmit_requested',
      expiresAt: null,
      reviewedBy: actor.userId,
      reviewedAt,
      reviewNote: body.note,
    });
    await recordAudit(tx, {
      actor,
      action: 'document.request_resubmission',
      entity: ENTITY,
      entityId: row.id,
      before: {
        ...keyValues(row),
        status: row.status,
        expiresAt: row.expiresAt,
        reviewNote: row.reviewNote,
      },
      after: {
        ...keyValues(row),
        status: 'resubmit_requested',
        expiresAt: null,
        reviewNote: body.note,
      },
      ip: meta.ip,
      keyFields: KEY_FIELDS,
      sensitiveFields: ['reviewNote'],
    });
    await queueResubmissionEmails(tx, row.athleteId, type.name);
  });
}

async function queueResubmissionEmails(
  tx: DbTransaction,
  athleteId: string,
  documentTypeName: string,
): Promise<void> {
  for (const recipient of await resubmissionRecipients(tx, athleteId)) {
    await queueEmail(tx, {
      to: recipient.email,
      template: 'document_resubmission',
      payload: { documentTypeName, athleteId, recipientName: recipient.fullName },
    });
  }
}
