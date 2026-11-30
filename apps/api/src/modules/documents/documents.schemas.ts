import {
  DOCUMENT_FOLDER_STATUSES,
  DOCUMENT_REQUIREMENTS,
  DOCUMENT_STATUSES,
} from '@escolinha/shared';
import { z } from 'zod';
import { noNul } from '../../http/schemas.js';

export const documentIdParamsSchema = z.object({ id: z.uuid() });

/** The longest note a reviewer may write when asking for a resubmission. */
export const MAX_REVIEW_NOTE_LENGTH = 500;

/**
 * One version of a document in an athlete's folder. The file itself is downloaded from
 * `GET /documents/:id/file`; nothing here says who uploaded or reviewed it.
 */
export const documentVersionSchema = z
  .object({
    id: z.uuid(),
    documentTypeId: z.uuid(),
    /** 1 for the first file of this type for this athlete, then one more per upload. */
    version: z.number().int(),
    /** As stored. The folder entry's `status` adds `missing` and `expired`. */
    status: z.enum(DOCUMENT_STATUSES),
    /** Set on approval when the type has a validity; a calendar date. */
    expiresAt: z.iso.date().nullable(),
    originalName: z.string(),
    /** Detected from the content when it was uploaded. */
    mimeType: z.string(),
    sizeBytes: z.number().int(),
    uploadedAt: z.iso.datetime(),
    /** Came with the public enrollment form and was added to the folder on approval (M4-D3). */
    fromEnrollment: z.boolean(),
    reviewedAt: z.iso.datetime().nullable(),
    /** Why a resubmission was asked for. Shown in the folder, never sent by email (M4-D20). */
    reviewNote: z.string().nullable(),
  })
  .meta({ id: 'DocumentVersion' });

export const folderDocumentTypeSchema = z
  .object({
    id: z.uuid(),
    name: z.string(),
    requirement: z.enum(DOCUMENT_REQUIREMENTS),
    minorsOnly: z.boolean(),
    /** Null = never expires. */
    validityMonths: z.number().int().nullable(),
  })
  .meta({ id: 'FolderDocumentType' });

export const documentFolderEntrySchema = z
  .object({
    documentType: folderDocumentTypeSchema,
    /** From the latest version: `missing` with none, `expired` once an approval has run out. */
    status: z.enum(DOCUMENT_FOLDER_STATUSES),
    current: documentVersionSchema.nullable(),
    /** Every older version, newest first. Nothing is ever deleted. */
    previousVersions: z.array(documentVersionSchema),
  })
  .meta({ id: 'DocumentFolderEntry' });

/**
 * The athlete's digital folder: every active document type that applies (minors-only ones only
 * while the athlete is a minor, today in Rio Verde), ordered by requirement, then name.
 */
export const documentFolderSchema = z
  .object({
    athleteId: z.uuid(),
    /** Under 18 today in Rio Verde; an athlete with no stored birth date counts as a minor. */
    minor: z.boolean(),
    types: z.array(documentFolderEntrySchema),
  })
  .meta({ id: 'DocumentFolder' });

/** Documents the multipart body; the handler reads the parts itself, after the permission check. */
export const uploadDocumentBodySchema = z.object({
  documentTypeId: z.uuid().describe('An active document type that applies to the athlete'),
  file: z
    .file()
    .describe('PDF, JPEG, PNG or WEBP, at most 10 MB; the type is read from the content'),
});

export const documentFileContentSchema = z.file().describe('The document, served inline');

export const reviewQueueQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(100_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

export const reviewQueueItemSchema = documentVersionSchema
  .extend({
    athlete: z.object({
      id: z.uuid(),
      fullName: z.string(),
      /** Shown as `#001` (`formatRegistration`). */
      registrationNumber: z.number().int(),
    }),
    documentType: z.object({ id: z.uuid(), name: z.string() }),
  })
  .meta({ id: 'ReviewQueueItem' });

/** Latest versions waiting for review, across every athlete, oldest first. */
export const reviewQueueSchema = z
  .object({
    documents: z.array(reviewQueueItemSchema),
    page: z.number().int(),
    pageSize: z.number().int(),
    /** Pending documents across all pages. */
    total: z.number().int(),
  })
  .meta({ id: 'ReviewQueue' });

export const requestResubmissionBodySchema = z.object({
  /** What to fix. Shown to the family in the folder; the email only names the type (M4-D20). */
  note: noNul(z.string().trim().min(1).max(MAX_REVIEW_NOTE_LENGTH)),
});
export type RequestResubmissionBody = z.infer<typeof requestResubmissionBodySchema>;
