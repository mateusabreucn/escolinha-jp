import {
  ATHLETE_STATUSES,
  CBAT_WARNINGS,
  COMPETITION_LEVELS,
  DOCUMENT_FOLDER_STATUSES,
  EVENT_ACCESS,
  EVENT_TYPES,
  PARTICIPATION_ORIGINS,
  PARTICIPATION_WARNINGS,
  RSVPS,
  SEXES,
  TRAVEL_AUTHORIZATION_STATUSES,
  convocationBodySchema as sharedConvocationBodySchema,
  eventBodySchema,
  eventCancelBodySchema,
  eventJoinBodySchema as sharedEventJoinBodySchema,
  eventUpdateSchema,
  participationDisciplinesBodySchema as sharedParticipationDisciplinesBodySchema,
  rsvpBodySchema as sharedRsvpBodySchema,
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
    /**
     * Participations whose latest travel authorization waits for review (0 on a cancelled
     * event). Only for management and admin, who review; null for anyone else (M7-D12).
     */
    authorizationsToReview: z.number().int().nullable(),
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

/** One athlete the caller acts for (self or linked), with what the caller may do for them. */
const ownAthleteSchema = z
  .object({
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
    /**
     * "Vou" / "Não vou": a participation, not cancelled; until the start for the family, at any
     * time for staff and coaches, who answer as staff even for their own athletes (M7-D7).
     */
    canAnswer: z.boolean(),
    /**
     * "Enviar autorização assinada": a linked guardian (never the athlete), the authorization is
     * required, none is waiting or approved, the event is not cancelled and its last day not over
     * (M7-D11).
     */
    canUpload: z.boolean(),
  })
  .meta({ id: 'EventOwnAthlete' });

/**
 * The athletes the caller acts for, in every view: on an exclusive event only the ones with a
 * participation, on an open one all of them. Empty for who acts for nobody.
 */
const ownAthletes = z.array(ownAthleteSchema);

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
    /**
     * A participation's latest travel authorization is approved: changing the dates, location,
     * city or UF shows "Este evento tem autorizações aprovadas. Confira se o termo ainda vale."
     * (M7-D11). The approvals stay.
     */
    hasApprovedAuthorizations: z.boolean(),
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
    athletes: ownAthletes,
  })
  .meta({ id: 'EventFullView' });

/** Any coach who is not management: the event and its participant count; no management action. */
export const eventCoachViewSchema = z
  .object({
    view: z.literal('coach'),
    ...detailFields,
    showOnWebsite: z.boolean(),
    participantCount: z.number().int(),
    athletes: ownAthletes,
  })
  .meta({ id: 'EventCoachView' });

/**
 * The athlete and guardians: the event and their own athletes only, never other participants or
 * counts (M7-D4). On an exclusive event only the athletes with a participation are listed.
 */
export const eventFamilyViewSchema = z
  .object({
    view: z.literal('family'),
    ...detailFields,
    athletes: ownAthletes,
  })
  .meta({ id: 'EventFamilyView' });

export const eventDetailSchema = z
  .discriminatedUnion('view', [eventFullViewSchema, eventCoachViewSchema, eventFamilyViewSchema])
  .meta({ id: 'EventDetail' });

export const putEventTemplateBodySchema = z.object({
  file: z.file().describe('A PDF of at most 10 MB; the type is read from the content'),
});

export const eventTemplateContentSchema = z.file().describe('The PDF, served inline');

// The agenda and the notices (M7-D12, D14)

/** Most calendar days one agenda request covers, both ends counted. */
export const MAX_AGENDA_DAYS = 62;

/** Years 2000 to 2099 only, like the month query. */
const agendaDay = z.iso.date().regex(/^20/, 'the year must be 2000 to 2099');

/** `GET /athletes/:id/events?from=&to=`: Rio Verde days, both included. */
export const agendaQuerySchema = z
  .object({ from: agendaDay, to: agendaDay })
  .refine(({ from, to }) => from <= to, { path: ['to'], message: 'to must not be before from' });

export const athleteAgendaSchema = z
  .object({
    athleteId: z.uuid(),
    from: z.iso.date(),
    to: z.iso.date(),
    /** By start. */
    events: z.array(
      z.object({
        ...eventFields,
        ...ownAthleteSchema.pick({
          participation: true,
          canJoin: true,
          canAnswer: true,
          canUpload: true,
        }).shape,
        /**
         * The travel authorization when one is required of this athlete; null when it is not, and
         * always for who may not read it (a coach).
         */
        authorization: z
          .object({ status: z.enum(TRAVEL_AUTHORIZATION_STATUSES), overdue: z.boolean() })
          .nullable(),
        /** "Nova": not opened by the caller, not cancelled, last day not over. */
        isNew: z.boolean(),
      }),
    ),
  })
  .meta({ id: 'AthleteAgenda' });

const noticeFields = { participationId: z.uuid(), event: z.object(eventFields) };

/** `GET /me/event-notices`. Every count of the panel is the length of one of these lists. */
export const eventNoticesSchema = z
  .object({
    /** Every athlete the caller acts for (self and linked), by name, also with nothing to show. */
    athletes: z.array(
      z.object({
        athleteId: z.uuid(),
        name: z.string(),
        /**
         * `rsvp`: no answer yet, on an event not cancelled and not started. `travel_authorization`:
         * required and missing or to be sent again, until the event's last day ends. One
         * participation may owe both.
         */
        actions: z.array(
          z.object({ kind: z.enum(['rsvp', 'travel_authorization']), ...noticeFields }),
        ),
        /** "Nova convocação": not opened by the caller, not cancelled, last day not over. */
        unseen: z.array(z.object(noticeFields)),
        /** "Hoje": events of today (Rio Verde) the athlete did not answer "Não vou" to. */
        today: z.array(z.object({ rsvp: z.enum(RSVPS), ...noticeFields })),
      }),
    ),
    /** The review queue's size, for management and admin; null for anyone else. */
    authorizationsToReview: z.number().int().nullable(),
  })
  .meta({ id: 'EventNotices' });

// Participations (M7-D5, D6, D7, D9)

export const participationIdParamsSchema = z.object({ id: z.uuid() });
export const eventParticipationParamsSchema = z.object({
  id: z.uuid(),
  participationId: z.uuid(),
});

/** `POST /events/:id/convocations`, `POST /events/:id/join`, `PUT /participations/:id/…`. */
export const convocationBodySchema = sharedConvocationBodySchema;
export const eventJoinBodySchema = sharedEventJoinBodySchema;
export const rsvpBodySchema = sharedRsvpBodySchema;
export const participationDisciplinesBodySchema = sharedParticipationDisciplinesBodySchema;

/** One participation, as the join and the RSVP routes answer it. */
export const eventParticipationSchema = z
  .object({
    id: z.uuid(),
    eventId: z.uuid(),
    athleteId: z.uuid(),
    origin: z.enum(PARTICIPATION_ORIGINS),
    rsvp: z.enum(RSVPS),
    /** When the last answer was recorded; null while `pending`. */
    rsvpAt: instant.nullable(),
  })
  .meta({ id: 'EventParticipation' });

/** `POST /events/:id/convocations`: who was added and who was skipped, with the reason (M7-D6). */
export const convocationResultSchema = z
  .object({
    added: z.array(z.object({ athleteId: z.uuid(), participationId: z.uuid(), name: z.string() })),
    skipped: z.array(
      z.object({
        athleteId: z.uuid(),
        name: z.string(),
        reason: z.enum(['already_participating', 'athlete_inactive']),
      }),
    ),
  })
  .meta({ id: 'ConvocationResult' });

const participationWarnings = z.array(z.enum(PARTICIPATION_WARNINGS));

/** `PUT /participations/:id/disciplines`: the stored list and its warnings, never a block. */
export const participationDisciplinesSchema = z
  .object({ disciplineIds: z.array(z.uuid()), warnings: participationWarnings })
  .meta({ id: 'ParticipationDisciplines' });

/** What every reader of the participant list sees of a row: no document or authorization. */
const participantFields = {
  participationId: z.uuid(),
  athleteId: z.uuid(),
  name: z.string(),
  /** Computed from the birth year in the event's year (CBAt); null without a birth date. */
  category: z.object({ id: z.uuid(), name: z.string() }).nullable(),
  athleteStatus: z.enum(ATHLETE_STATUSES),
  /** Picks the CBAt programme to suggest (M7-D9); null when none is recorded. */
  sex: z.enum(SEXES).nullable(),
  origin: z.enum(PARTICIPATION_ORIGINS),
  rsvp: z.enum(RSVPS),
  rsvpAt: instant.nullable(),
  disciplines: z.array(z.object({ id: z.uuid(), name: z.string() })),
  warnings: participationWarnings,
};

/** A coach's row: the list fields only. It has no checklist field at all (M7-D10, G). */
export const participantListRowSchema = z
  .object(participantFields)
  .meta({ id: 'EventParticipantListRow' });

/**
 * Management's row: the list fields, the travel authorization (any event that asks for it) and,
 * on a competition, the checklist (M7-D10, D11).
 */
export const participantChecklistRowSchema = z
  .object({
    ...participantFields,
    travelAuthorization: z.object({
      /**
       * Minor on the event's start date (no stored birth date counts as a minor), the event asks
       * for it and RSVP is not `no` (M7-D11).
       */
      required: z.boolean(),
      /** The latest version's status; `missing` when none was sent. */
      status: z.enum(TRAVEL_AUTHORIZATION_STATUSES),
      /** "Atrasada": required, missing or resubmission requested, and the event has started. */
      overdue: z.boolean(),
    }),
    /** Null when the event is not a competition (`external_competition`). */
    checklist: z
      .object({
        /**
         * Every active document type with requirement `competition` that applies to the athlete
         * on the start date, by name, judged with the folder rules on that date (an approved one
         * expiring before it is `expired`).
         */
        documents: z.array(
          z.object({
            documentTypeId: z.uuid(),
            name: z.string(),
            status: z.enum(DOCUMENT_FOLDER_STATUSES),
          }),
        ),
        /** Never blocking: no CBAt number, no inscription validity or one ending too soon. */
        cbatWarnings: z.array(z.enum(CBAT_WARNINGS)),
        /**
         * "Pronto": RSVP `yes`, every document approved and valid on the start date, and the
         * authorization approved or not required. Never true for RSVP `no`.
         */
        ready: z.boolean(),
      })
      .nullable(),
  })
  .meta({ id: 'EventParticipantChecklistRow' });

/** `GET /events/:id/participations`: management gets the checklist, any coach the list. */
export const participantListSchema = z
  .discriminatedUnion('view', [
    z.object({
      view: z.literal('checklist'),
      participants: z.array(participantChecklistRowSchema),
    }),
    z.object({ view: z.literal('list'), participants: z.array(participantListRowSchema) }),
  ])
  .meta({ id: 'EventParticipantList' });

export type EventParticipation = z.infer<typeof eventParticipationSchema>;
export type ConvocationResult = z.infer<typeof convocationResultSchema>;
export type ParticipantList = z.infer<typeof participantListSchema>;
export type ParticipantListRow = z.infer<typeof participantListRowSchema>;
export type ParticipantChecklistRow = z.infer<typeof participantChecklistRowSchema>;
export type EventOwnAthlete = z.infer<typeof ownAthleteSchema>;

export type AthleteAgenda = z.infer<typeof athleteAgendaSchema>;
export type EventNotices = z.infer<typeof eventNoticesSchema>;
export type EventListItem = z.infer<typeof eventListItemSchema>;
export type EventFullView = z.infer<typeof eventFullViewSchema>;
export type EventCoachView = z.infer<typeof eventCoachViewSchema>;
export type EventFamilyView = z.infer<typeof eventFamilyViewSchema>;
export type EventDetail = z.infer<typeof eventDetailSchema>;
