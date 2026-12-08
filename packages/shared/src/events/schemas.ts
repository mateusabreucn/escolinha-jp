import { z } from 'zod';
import { brazilianStateSchema } from '../address/states.js';
import { COMPETITION_LEVELS, type CompetitionLevel } from '../marks/labels.js';
import { optionalText, requiredText } from '../trainings/content.js';
import { eventTooLong, type Instant } from './days.js';
import { EVENT_ACCESS, EVENT_TYPES, type EventAccess, type EventType } from './labels.js';

const MAX_URL_LENGTH = 500;
const MAX_EVENT_CATEGORIES = 20;
const MAX_PARTICIPATION_DISCIPLINES = 50;
const MAX_CONVOKED_GROUPS = 100;
const MAX_CONVOKED_ATHLETES = 500;

const distinctIds = (max: number) =>
  z
    .array(z.uuid())
    .max(max)
    .refine((ids) => new Set(ids).size === ids.length, 'ids must be distinct');

// Shown as a link, never fetched. An empty form field means none.
const httpsUrl = z
  .union([
    z.literal('').transform(() => null),
    z
      .string()
      .trim()
      .max(MAX_URL_LENGTH)
      .regex(/^https:\/\/[^\s\p{Cc}]+$/iu)
      .pipe(z.url()),
  ])
  .nullish();

const instant = z.iso.datetime({ offset: true });

const eventFields = {
  title: requiredText(120),
  type: z.enum(EVENT_TYPES),
  access: z.enum(EVENT_ACCESS),
  startsAt: instant,
  endsAt: instant,
  location: optionalText(200),
  city: optionalText(80),
  state: brazilianStateSchema.nullish(),
  description: optionalText(4000),
  infoUrl: httpsUrl,
  resultsUrl: httpsUrl,
  level: z.enum(COMPETITION_LEVELS).nullish(),
  organizerName: optionalText(120),
  /** The competition's categories, used to suggest disciplines. */
  categoryIds: distinctIds(MAX_EVENT_CATEGORIES),
  countsForAttendance: z.boolean(),
  requiresTravelAuthorization: z.boolean(),
  showOnWebsite: z.boolean(),
};

function endsAfterItStarts(
  body: { startsAt?: string; endsAt?: string },
  ctx: z.RefinementCtx,
): void {
  if (!body.startsAt || !body.endsAt) return;
  if (Date.parse(body.endsAt) > Date.parse(body.startsAt)) return;
  ctx.addIssue({ code: 'custom', path: ['endsAt'], message: 'an event ends after it starts' });
}

/** The body of `POST /events` (M7-D2). The rules with their own codes are in `eventProblem`. */
export const eventBodySchema = z
  .object({
    ...eventFields,
    access: eventFields.access.default('exclusive'),
    categoryIds: eventFields.categoryIds.default([]),
    countsForAttendance: eventFields.countsForAttendance.default(false),
    requiresTravelAuthorization: eventFields.requiresTravelAuthorization.default(false),
    showOnWebsite: eventFields.showOnWebsite.default(false),
  })
  .superRefine(endsAfterItStarts);
export type EventBody = z.infer<typeof eventBodySchema>;

/**
 * The body of `PATCH /events/:id`: only what changes; `null` clears. The two addresses are
 * optional already (`nullish`) and are set again after `.partial()`: wrapped twice, the OpenAPI
 * transform documents them as `anyOf: []`, and the generated client then refuses an address.
 */
export const eventUpdateSchema = z
  .object(eventFields)
  .partial()
  .extend({ infoUrl: eventFields.infoUrl, resultsUrl: eventFields.resultsUrl })
  .refine((body) => Object.keys(body).length > 0, { message: 'Informe ao menos um campo.' })
  .superRefine(endsAfterItStarts);
export type EventUpdate = z.infer<typeof eventUpdateSchema>;

/** The event rules with their own error codes; an edit applies them to the merged row. */
export function eventProblem(event: {
  type: EventType;
  access: EventAccess;
  startsAt: Instant;
  endsAt: Instant;
  showOnWebsite: boolean;
  level?: CompetitionLevel | null;
  organizerName?: string | null;
}):
  | 'invalid_event_period'
  | 'event_too_long'
  | 'level_only_for_competitions'
  | 'website_requires_open_event'
  | null {
  if (new Date(event.endsAt) <= new Date(event.startsAt)) return 'invalid_event_period';
  if (eventTooLong(event)) return 'event_too_long';
  if (event.type !== 'external_competition' && (event.level || event.organizerName)) {
    return 'level_only_for_competitions';
  }
  if (event.showOnWebsite && event.access !== 'open') return 'website_requires_open_event';
  return null;
}

/** The body of `POST /events/:id/cancel` (M7-D8). */
export const eventCancelBodySchema = z.object({ reason: requiredText(500) });
export type EventCancelBody = z.infer<typeof eventCancelBodySchema>;

/** The body of `POST /events/:id/convocations` (M7-D6): at least one group or athlete. */
export const convocationBodySchema = z
  .object({
    groupIds: z.array(z.uuid()).max(MAX_CONVOKED_GROUPS).default([]),
    athleteIds: z.array(z.uuid()).max(MAX_CONVOKED_ATHLETES).default([]),
  })
  .refine((body) => body.groupIds.length + body.athleteIds.length > 0, {
    message: 'Escolha ao menos um grupo ou atleta.',
  });
export type ConvocationBody = z.infer<typeof convocationBodySchema>;

/** The body of `POST /events/:id/join` (M7-D5). */
export const eventJoinBodySchema = z.object({ athleteId: z.uuid() });
export type EventJoinBody = z.infer<typeof eventJoinBodySchema>;

/** The body of `PUT /participations/:id/rsvp` (M7-D7): an answer never goes back to `pending`. */
export const rsvpBodySchema = z.object({ rsvp: z.enum(['yes', 'no']) });
export type RsvpBody = z.infer<typeof rsvpBodySchema>;

/** The body of `PUT /participations/:id/disciplines` (M7-D9). */
export const participationDisciplinesBodySchema = z.object({
  disciplineIds: distinctIds(MAX_PARTICIPATION_DISCIPLINES),
});
export type ParticipationDisciplinesBody = z.infer<typeof participationDisciplinesBodySchema>;

/** The body of `POST /travel-authorizations/:id/review` (M7-D11): a new upload needs a note. */
export const travelAuthorizationReviewBodySchema = z
  .object({
    decision: z.enum(['approved', 'resubmit_requested']),
    note: optionalText(500),
  })
  .superRefine((body, ctx) => {
    if (body.decision === 'resubmit_requested' && !body.note) {
      ctx.addIssue({ code: 'custom', path: ['note'], message: 'Explique o que precisa mudar.' });
    }
  });
export type TravelAuthorizationReviewBody = z.infer<typeof travelAuthorizationReviewBodySchema>;
