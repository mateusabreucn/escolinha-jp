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
    agreementAccepted: z.boolean().optional(),
    imageConsent: z.boolean().optional(),
    dataConsent: z.boolean().optional(),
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

/**
 * One queue row. No CPF, health or socioeconomic field: the detail route has the snapshot. The
 * only addition to the name is the modality ids of the snapshot, which the panel resolves from
 * the catalog.
 */
export const enrollmentSummarySchema = z
  .object({
    ...enrollmentSummaryShape,
    athleteName: z.string(),
    modalityIds: z.array(z.string()),
  })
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
    /** The athlete created on approval; null until the enrollment is approved. */
    athleteId: z.uuid().nullable(),
    files: z.array(enrollmentFileSchema),
  })
  .meta({ id: 'EnrollmentDetail' });

export const rejectEnrollmentBodySchema = z.object({
  reason: noNul(z.string().trim().min(1).max(500)),
});

/** A stored file, streamed with its detected type (PDF, JPEG, PNG or WEBP). */
export const enrollmentFileContentSchema = z.file().describe('The file, served inline');

/** The stored snapshot as the approval reads it. */
export type StoredEnrollmentForm = z.output<typeof enrollmentFormDataSchema>;

// Approval (M4-D8, D9, D10)

/**
 * What happens to a person's login on approval (M4-D9). `email_unverified` (M4-D22): a matched
 * person with no login whose stored contact email is missing or differs from the form's gets no
 * login now; management invites them later from the athlete's guardians.
 */
export const LOGIN_OUTCOMES = [
  'will_invite',
  'has_login',
  'no_email',
  'email_conflict',
  'email_unverified',
] as const;
export type LoginOutcome = (typeof LOGIN_OUTCOMES)[number];

/** What stops an approval; the approve route answers 409 with the first one's code. */
export const BLOCKING_PROBLEMS = [
  'already_athlete',
  'minor_without_guardian',
  'email_conflict',
] as const;
export type BlockingProblemCode = (typeof BLOCKING_PROBLEMS)[number];

const personPreviewShape = {
  fullName: z.string(),
  /** `existing`: a person with this CPF is already stored and is linked, never overwritten. */
  match: z.enum(['new', 'existing']),
  /** The stored person's id when `match` is `existing`. */
  personId: z.uuid().nullable(),
  /** Fields the form fills with a value other than the stored person's (`existing` only). */
  differences: z.array(
    z.object({
      /** The `people` field in camelCase: `fullName`, `phone`, `contactEmail`, `addressZip`… */
      field: z.string(),
      formValue: z.string().nullable(),
      storedValue: z.string().nullable(),
    }),
  ),
  login: z.object({
    outcome: z.enum(LOGIN_OUTCOMES),
    /**
     * The email to invite, the existing login's email, or the form's email (`email_conflict`,
     * `email_unverified`); null for `no_email`.
     */
    email: z.string().nullable(),
  }),
};

export const approvalPreviewSchema = z
  .object({
    enrollmentId: z.uuid(),
    athlete: z.object({
      ...personPreviewShape,
      /** Under 18 on the approval day (M4-D10). */
      minor: z.boolean(),
    }),
    guardians: z.array(
      z.object({
        ...personPreviewShape,
        relationship: z.enum(GUARDIAN_RELATIONSHIPS),
        /** The first guardian in the form becomes the primary guardian. */
        isPrimary: z.boolean(),
      }),
    ),
    /** Active modalities the athlete starts on the approval day; unknown or inactive ones are left out. */
    modalities: z.array(z.object({ id: z.uuid(), name: z.string() })),
    /** The enrollment's files, as the versions they become in the athlete's folder (M4-D3). */
    documents: z.array(
      z.object({
        fileId: z.uuid(),
        documentTypeId: z.uuid(),
        documentTypeName: z.string(),
        version: z.number().int(),
      }),
    ),
    /** Empty when the enrollment can be approved. */
    blockingProblems: z.array(
      z.object({
        code: z.enum(BLOCKING_PROBLEMS),
        message: z.string().describe('pt-BR message the panel can show as is'),
        subject: z.enum(['athlete', 'guardian']),
        /** Position of the guardian in the form, for a guardian's problem. */
        guardianIndex: z.number().int().nullable(),
      }),
    ),
  })
  .meta({ id: 'ApprovalPreview' });

export const enrollmentApprovalSchema = z
  .object({
    athleteId: z.uuid(),
    /** Shown as `#001` (`formatRegistration`). */
    registrationNumber: z.number().int(),
    enrollment: enrollmentDetailSchema,
  })
  .meta({ id: 'EnrollmentApproval' });
