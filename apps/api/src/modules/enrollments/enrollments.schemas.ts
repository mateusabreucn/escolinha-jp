import {
  BLOOD_TYPES,
  ENROLLMENT_STATUSES,
  GUARDIAN_RELATIONSHIPS,
  MAX_ENROLLMENT_GUARDIANS,
  SEXES,
} from '@escolinha/shared';
import { z } from 'zod';
import { noNul } from '../../http/schemas.js';

/** Most files one public submission may carry (M4-D3). */
export const MAX_ENROLLMENT_FILES = 6;

export const enrollmentIdParamsSchema = z.object({ id: z.uuid() });
export const enrollmentFileParamsSchema = z.object({ id: z.uuid(), fileId: z.uuid() });

// Public form

const optionSchema = z.object({ id: z.uuid(), name: z.string() });

/** What the public form needs to render: nothing else is public (M4-D1). */
export const enrollmentOptionsSchema = z
  .object({
    /** Active top-level modalities, each with its active children. */
    modalities: z.array(optionSchema.extend({ children: z.array(optionSchema) })),
    /** The active enrollment document types offered in the "Documentos" step (M4-D3). */
    documentTypes: z.array(optionSchema.extend({ minorsOnly: z.boolean() })),
  })
  .meta({ id: 'EnrollmentOptions' });

/**
 * The multipart body of `POST /public/enrollments`, for the OpenAPI document only: the handler
 * reads the parts itself (see `readSubmission`).
 */
export function submitEnrollmentBodySchema(formSchema: z.ZodType) {
  return z.object({
    snapshot: formSchema.describe(
      'The enrollment form, sent as one JSON text part of at most 64 KB',
    ),
    website: z
      .string()
      .max(200)
      .optional()
      .describe('Honeypot: a field people never see. It must be absent or empty'),
    documentTypeIds: z
      .array(z.uuid())
      .max(MAX_ENROLLMENT_FILES)
      .optional()
      .describe(
        'One active enrollment document type id per file: the n-th id is the type of the n-th file',
      ),
    documents: z
      .array(z.file())
      .max(MAX_ENROLLMENT_FILES)
      .optional()
      .describe('PDF, JPEG, PNG or WEBP, at most 10 MB each and 30 MB in total'),
  });
}

export const enrollmentProtocolSchema = z
  .object({ protocol: z.string().describe('INS-<year>-<NNNN>') })
  .meta({ id: 'EnrollmentProtocol' });

// The stored snapshot, as the queue reads it back. It mirrors the output of
// `enrollmentFormSchema` without its transforms and date rules, so serialising never re-validates
// an old snapshot against today's date.

const optional = z.string().optional();

export const enrollmentFormDataSchema = z
  .object({
    athlete: z.object({
      fullName: z.string(),
      cpf: z.string(),
      rg: optional,
      birthDate: z.string(),
      sex: z.enum(SEXES),
      phone: z.string(),
      email: optional,
    }),
    address: z.object({
      zip: z.string(),
      street: z.string(),
      number: z.string(),
      complement: optional,
      district: z.string(),
      city: z.string(),
      state: z.string(),
    }),
    school: z.object({ name: optional, grade: optional }),
    health: z.object({
      bloodType: z.enum(BLOOD_TYPES).optional(),
      allergies: optional,
      medicalNotes: optional,
    }),
    emergencyContact: z.object({ name: z.string(), phone: z.string() }),
    sizes: z.object({ shirt: optional, shorts: optional, shoe: z.number().int().optional() }),
    modalityIds: z.array(z.string()),
    imageConsent: z.boolean(),
    dataConsent: z.boolean(),
    guardians: z
      .array(
        z.object({
          fullName: z.string(),
          cpf: z.string(),
          relationship: z.enum(GUARDIAN_RELATIONSHIPS),
          phone: z.string(),
          email: optional,
        }),
      )
      .max(MAX_ENROLLMENT_GUARDIANS),
    socioeconomic: z.object({
      familyIncomeRange: optional,
      householdSize: z.number().int().optional(),
      schoolType: optional,
      socialProgram: z.boolean().optional(),
    }),
  })
  .meta({ id: 'EnrollmentFormData' });

// Queue

export const enrollmentListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(100_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
  status: z.enum(ENROLLMENT_STATUSES).optional(),
  /** Part of the athlete's name, of the protocol, or of the athlete's CPF (punctuation ignored). */
  search: noNul(z.string().trim().max(120)).optional(),
});

const enrollmentSummaryShape = {
  id: z.uuid(),
  protocol: z.string(),
  status: z.enum(ENROLLMENT_STATUSES),
  submittedAt: z.iso.datetime(),
  /** The athlete's CPF matches another open enrollment or an existing person (M4-D12). */
  possibleDuplicate: z.boolean(),
};

/** One queue row. No CPF, health or socioeconomic field: the detail route has the snapshot. */
export const enrollmentSummarySchema = z
  .object({ ...enrollmentSummaryShape, athleteName: z.string() })
  .meta({ id: 'EnrollmentSummary' });

export const enrollmentListSchema = z
  .object({
    enrollments: z.array(enrollmentSummarySchema),
    page: z.number().int(),
    pageSize: z.number().int(),
    /** Enrollments matching the filters, across all pages. */
    total: z.number().int(),
  })
  .meta({ id: 'EnrollmentList' });

export const enrollmentFileSchema = z
  .object({
    id: z.uuid(),
    documentTypeId: z.uuid(),
    documentTypeName: z.string(),
    originalName: z.string(),
    mimeType: z.string(),
    sizeBytes: z.number().int(),
  })
  .meta({ id: 'EnrollmentFile' });

export const enrollmentDetailSchema = z
  .object({
    ...enrollmentSummaryShape,
    formData: enrollmentFormDataSchema,
    reviewedBy: z.uuid().nullable(),
    reviewedAt: z.iso.datetime().nullable(),
    rejectionReason: z.string().nullable(),
    files: z.array(enrollmentFileSchema),
  })
  .meta({ id: 'EnrollmentDetail' });

export const rejectEnrollmentBodySchema = z.object({
  reason: noNul(z.string().trim().min(1).max(500)),
});

/** A stored file, streamed with its detected type (PDF, JPEG, PNG or WEBP). */
export const enrollmentFileContentSchema = z.file().describe('The file, served inline');
