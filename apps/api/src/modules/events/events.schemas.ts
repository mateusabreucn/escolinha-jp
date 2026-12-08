import {
  COMPETITION_LEVELS,
  EVENT_ACCESS,
  EVENT_TYPES,
  PARTICIPATION_ORIGINS,
  RSVPS,
  eventBodySchema,
  eventCancelBodySchema,
  eventUpdateSchema,
} from '@escolinha/shared';
import { z } from 'zod';

/** `POST /events`, `PATCH /events/:id`, `POST /events/:id/cancel`: the shared schemas (M7-D2, D8). */
export const createEventBodySchema = eventBodySchema;
export const updateEventBodySchema = eventUpdateSchema;
export const cancelEventBodySchema = eventCancelBodySchema;

export const eventIdParamsSchema = z.object({ id: z.uuid() });

/**
 * `GET /events?month=YYYY-MM&type=`: the events of one Rio Verde month, optionally of one type.
 * Years 2000 to 2099 only: the date helpers cannot place a five-digit year (`9999-12` + 1 month).
 */
export const eventListQuerySchema = z.object({
  month: z.string().regex(/^20\d{2}-(0[1-9]|1[0-2])$/, 'month must be YYYY-MM, 2000 to 2099'),
  type: z.enum(EVENT_TYPES).optional(),
});

const instant = z.iso.datetime();

/** The event's fields every view carries: what anyone who sees the event may read. */
const eventFields = {
  id: z.uuid(),
  title: z.string(),
  type: z.enum(EVENT_TYPES),
  access: z.enum(EVENT_ACCESS),
  startsAt: instant,
  endsAt: instant,
  location: z.string().nullable(),
  city: z.string().nullable(),
  state: z.string().nullable(),
  countsForAttendance: z.boolean(),
  requiresTravelAuthorization: z.boolean(),
  /** "Cancelado": set when the event was cancelled; it stays listed (M7-D8). */
  cancelledAt: instant.nullable(),
};

/** One row of `GET /events`. */
export const eventListItemSchema = z
  .object({
    ...eventFields,
    /** Participations of any RSVP. Only for management, admin and coaches; null for anyone else. */
    participantCount: z.number().int().nullable(),
  })
  .meta({ id: 'EventListItem' });
export const eventListSchema = z.array(eventListItemSchema);

const detailFields = {
  ...eventFields,
  description: z.string().nullable(),
  infoUrl: z.string().nullable(),
  resultsUrl: z.string().nullable(),
  level: z.enum(COMPETITION_LEVELS).nullable(),
  organizerName: z.string().nullable(),
  /** The competition's categories, used to suggest disciplines. */
  categoryIds: z.array(z.uuid()),
  cancelReason: z.string().nullable(),
  /** The event's own template or the default one can be downloaded (`GET /events/:id/template`). */
  templateAvailable: z.boolean(),
};

const storedTemplateSchema = z.object({ name: z.string(), uploadedAt: instant });

/** Management and admin: everything, with what they may do now. */
export const eventFullViewSchema = z
  .object({
    view: z.literal('full'),
    ...detailFields,
    showOnWebsite: z.boolean(),
    participantCount: z.number().int(),
    /** The event's own template; null when the default (or none) applies. */
    ownTemplate: storedTemplateSchema.nullable(),
    createdAt: instant,
    updatedAt: instant,
    /** Not cancelled: edit, upload the template. */
    canEdit: z.boolean(),
    /** Not cancelled yet (cancelling is final). */
    canCancel: z.boolean(),
    /** No participation and no roll call session (otherwise only cancelling, M7-D8). */
    canDelete: z.boolean(),
    /** "Conta na frequência" may still change: not cancelled, last day not over (M7-D32). */
    canChangeAttendance: z.boolean(),
  })
  .meta({ id: 'EventFullView' });

/** Any coach who is not management: the event and its participant count; no management action. */
export const eventCoachViewSchema = z
  .object({
    view: z.literal('coach'),
    ...detailFields,
    showOnWebsite: z.boolean(),
    participantCount: z.number().int(),
  })
  .meta({ id: 'EventCoachView' });

/** One athlete the caller acts for (self or linked), with what the caller may do for them. */
const familyAthleteSchema = z.object({
  athleteId: z.uuid(),
  name: z.string(),
  /** The athlete's own participation; null when they have none (open events only). */
  participation: z
    .object({
      id: z.uuid(),
      origin: z.enum(PARTICIPATION_ORIGINS),
      rsvp: z.enum(RSVPS),
    })
    .nullable(),
  /** "Participar": open event, not cancelled, not started, athlete not inactive (M7-D5). */
  canJoin: z.boolean(),
  /** "Vou" / "Não vou": a participation, not cancelled, not started (M7-D7). */
  canAnswer: z.boolean(),
  /**
   * "Enviar autorização assinada": a linked guardian (never the athlete), the authorization is
   * required, none is waiting or approved, the event is not cancelled and its last day not over
   * (M7-D11).
   */
  canUpload: z.boolean(),
});

/**
 * The athlete and guardians: the event and their own athletes only, never other participants or
 * counts (M7-D4). On an exclusive event only the athletes with a participation are listed.
 */
export const eventFamilyViewSchema = z
  .object({
    view: z.literal('family'),
    ...detailFields,
    athletes: z.array(familyAthleteSchema),
  })
  .meta({ id: 'EventFamilyView' });

export const eventDetailSchema = z
  .discriminatedUnion('view', [eventFullViewSchema, eventCoachViewSchema, eventFamilyViewSchema])
  .meta({ id: 'EventDetail' });

export const putEventTemplateBodySchema = z.object({
  file: z.file().describe('A PDF of at most 10 MB; the type is read from the content'),
});

export const eventTemplateContentSchema = z.file().describe('The PDF, served inline');

export type EventListItem = z.infer<typeof eventListItemSchema>;
export type EventFullView = z.infer<typeof eventFullViewSchema>;
export type EventCoachView = z.infer<typeof eventCoachViewSchema>;
export type EventFamilyView = z.infer<typeof eventFamilyViewSchema>;
export type EventDetail = z.infer<typeof eventDetailSchema>;
