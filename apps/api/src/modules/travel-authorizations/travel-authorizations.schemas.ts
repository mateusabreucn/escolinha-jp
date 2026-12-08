import {
  DOCUMENT_STATUSES,
  TRAVEL_AUTHORIZATION_STATUSES,
  travelAuthorizationReviewBodySchema as sharedReviewBodySchema,
} from '@escolinha/shared';
import { z } from 'zod';

export const participationIdParamsSchema = z.object({ id: z.uuid() });
export const travelAuthorizationIdParamsSchema = z.object({ id: z.uuid() });

/** `POST /travel-authorizations/:id/review`: a new upload needs a note (M7-D11). */
export const reviewBodySchema = sharedReviewBodySchema;

/** `GET /travel-authorizations?status=pending`: only the queue of pending ones exists. */
export const reviewQueueQuerySchema = z.object({ status: z.literal('pending') });

export const uploadBodySchema = z.object({
  file: z.file().describe('A PDF, JPEG or PNG of at most 10 MB; the type is read from the content'),
});

export const travelAuthorizationFileSchema = z.file().describe('The signed term, served inline');

const instant = z.iso.datetime();

/** One version of a participation's signed term, as the family and management see it. */
export const travelAuthorizationVersionSchema = z
  .object({
    id: z.uuid(),
    participationId: z.uuid(),
    version: z.number().int(),
    status: z.enum(DOCUMENT_STATUSES),
    originalName: z.string(),
    mimeType: z.string(),
    sizeBytes: z.number().int(),
    uploadedAt: instant,
    /** Who sent it: a linked guardian or management. */
    uploadedBy: z.object({ name: z.string() }),
    reviewedAt: instant.nullable(),
    reviewedBy: z.object({ name: z.string() }).nullable(),
    /** Set when a new upload was requested: what must change. */
    reviewNote: z.string().nullable(),
  })
  .meta({ id: 'TravelAuthorizationVersion' });

/** `GET /participations/:id/travel-authorizations`: the state and every version, newest first. */
export const travelAuthorizationSummarySchema = z
  .object({
    participationId: z.uuid(),
    /**
     * Minor on the event's start date (no stored birth date counts as a minor), the event asks
     * for it and RSVP is not `no` (M7-D11).
     */
    required: z.boolean(),
    /** The latest version's status; `missing` when none was sent. */
    status: z.enum(TRAVEL_AUTHORIZATION_STATUSES),
    /** "Atrasada": required, missing or resubmission requested, and the event has started. */
    overdue: z.boolean(),
    /**
     * "Enviar autorização assinada": the caller may upload (a linked guardian or management),
     * it is required, none is pending or approved, the event is not cancelled and, for a
     * guardian, its last day is not over.
     */
    canUpload: z.boolean(),
    versions: z.array(travelAuthorizationVersionSchema),
  })
  .meta({ id: 'TravelAuthorizationSummary' });

/** One row of the management queue: the latest pending version with its event and athlete. */
export const travelAuthorizationQueueItemSchema = z
  .object({
    ...travelAuthorizationVersionSchema.shape,
    event: z.object({ id: z.uuid(), title: z.string(), startsAt: instant, endsAt: instant }),
    athlete: z.object({ id: z.uuid(), name: z.string() }),
  })
  .meta({ id: 'TravelAuthorizationQueueItem' });

/** `GET /travel-authorizations?status=pending`: oldest upload first. */
export const travelAuthorizationQueueSchema = z
  .object({ authorizations: z.array(travelAuthorizationQueueItemSchema) })
  .meta({ id: 'TravelAuthorizationQueue' });

export type TravelAuthorizationVersion = z.infer<typeof travelAuthorizationVersionSchema>;
export type TravelAuthorizationSummary = z.infer<typeof travelAuthorizationSummarySchema>;
export type TravelAuthorizationQueue = z.infer<typeof travelAuthorizationQueueSchema>;
