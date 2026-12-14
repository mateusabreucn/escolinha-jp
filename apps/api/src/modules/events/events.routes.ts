import {
  validatorCompiler as zodValidator,
  type FastifyPluginAsyncZod,
} from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { Db } from '../../db/client.js';
import { errorResponseSchema, HttpError } from '../../http/errors.js';
import { requireSession, sessionOf } from '../auth/auth.plugin.js';
import { SubmissionSlots } from '../enrollments/enrollments.upload.js';
import { readSingleFile } from '../files/files.multipart.js';
import { NOOP_SITE_REVALIDATOR, type SiteRevalidator } from '../site/revalidate.js';
import { athleteAgenda, eventNotices } from './agenda.service.js';
import {
  agendaQuerySchema,
  athleteAgendaSchema,
  eventNoticesSchema,
  cancelEventBodySchema,
  convocationBodySchema,
  convocationResultSchema,
  createEventBodySchema,
  eventDetailSchema,
  eventFullViewSchema,
  eventIdParamsSchema,
  eventJoinBodySchema,
  eventListQuerySchema,
  eventListSchema,
  eventParticipationParamsSchema,
  eventParticipationSchema,
  eventTemplateContentSchema,
  participantListSchema,
  participationDisciplinesBodySchema,
  participationDisciplinesSchema,
  participationIdParamsSchema,
  putEventTemplateBodySchema,
  rsvpBodySchema,
  updateEventBodySchema,
} from './events.schemas.js';
import {
  cancelEvent,
  createEvent,
  deleteEventAs,
  eventTemplateFileId,
  getEvent,
  listEvents,
  markEventSeen,
  putEventTemplate,
  updateEventAs,
  type EventsDeps,
} from './events.service.js';
import {
  answerRsvp,
  convoke,
  joinEvent,
  listParticipants,
  removeParticipation,
  setParticipationDisciplines,
} from './participations.service.js';

export interface EventsRoutesOptions {
  db: Db;
  now: () => Date;
  siteRevalidator?: SiteRevalidator;
}

/** The most templates read into memory at once, across every user, like the other uploads. */
export const MAX_CONCURRENT_EVENT_TEMPLATE_UPLOADS = 3;

const invalidTemplate = () =>
  new HttpError(400, 'invalid_file', 'Envie o modelo em um arquivo PDF.');

const tags = ['events'];

/** Refusals of a route on one event. 404 also stands for an event the caller may not see. */
const oneEventErrors = {
  400: errorResponseSchema,
  401: errorResponseSchema,
  403: errorResponseSchema,
  404: errorResponseSchema,
};

/**
 * Events (M7 spec §5, M7-D2, D3, D4, D8, D11, D12). Every route needs a session; the service
 * checks `can()` on the loaded event. An event the caller may not see answers 404 like one that
 * does not exist; one they see but may not change answers 403. Non-GET requests also pass the
 * Origin check.
 */
export const eventsRoutes: FastifyPluginAsyncZod<EventsRoutesOptions> = (
  app,
  { db, now, siteRevalidator = NOOP_SITE_REVALIDATOR },
) => {
  const deps: EventsDeps = {
    db,
    now,
    files: app.files,
    // One counter per app: the memory it protects is this process's.
    uploadSlots: new SubmissionSlots(MAX_CONCURRENT_EVENT_TEMPLATE_UPLOADS),
    siteRevalidator,
  };

  // Exclusive events and minors' trips: never kept by a browser or proxy cache.
  app.addHook('onSend', (_request, reply, payload, done) => {
    if (!reply.hasHeader('cache-control')) reply.header('cache-control', 'no-store');
    done(null, payload);
  });

  app.get(
    '/events',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: 'List the events of a month the caller may see, with counts for staff',
        querystring: eventListQuerySchema,
        response: {
          200: eventListSchema,
          400: errorResponseSchema,
          401: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      return reply.code(200).send(await listEvents(db, actor, request.query));
    },
  );

  app.post(
    '/events',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: 'Create an event',
        body: createEventBodySchema,
        // 400 codes: validation_failed, invalid_event_period, event_too_long,
        // website_requires_open_event, level_only_for_competitions, category_not_found.
        response: {
          201: eventFullViewSchema,
          400: errorResponseSchema,
          401: errorResponseSchema,
          403: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const event = await createEvent(deps, actor, request.body, { ip: request.ip });
      return reply.code(201).send(event);
    },
  );

  app.get(
    '/events/:id',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: "Read an event in the caller's view (full, coach or family)",
        params: eventIdParamsSchema,
        response: {
          200: eventDetailSchema,
          400: errorResponseSchema,
          401: errorResponseSchema,
          404: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      return reply.code(200).send(await getEvent(deps, actor, request.params.id));
    },
  );

  app.patch(
    '/events/:id',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: 'Change an event (access, dates, "Conta na frequência" and the other fields)',
        params: eventIdParamsSchema,
        body: updateEventBodySchema,
        // 400 codes: as POST /events. 409: event_cancelled, event_attendance_locked,
        // event_has_attendance, attendance_month_closed.
        response: { 200: eventFullViewSchema, ...oneEventErrors, 409: errorResponseSchema },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const event = await updateEventAs(deps, actor, request.params.id, request.body, {
        ip: request.ip,
      });
      return reply.code(200).send(event);
    },
  );

  app.post(
    '/events/:id/cancel',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: 'Cancel an event with a reason (final)',
        params: eventIdParamsSchema,
        body: cancelEventBodySchema,
        // 409 codes: event_cancelled, attendance_month_closed.
        response: { 200: eventFullViewSchema, ...oneEventErrors, 409: errorResponseSchema },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const event = await cancelEvent(deps, actor, request.params.id, request.body, {
        ip: request.ip,
      });
      return reply.code(200).send(event);
    },
  );

  app.delete(
    '/events/:id',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: 'Delete an event that never had participants or a roll call',
        params: eventIdParamsSchema,
        // 409 codes: event_has_participants, event_has_attendance.
        response: {
          204: z.undefined().describe('No content'),
          ...oneEventErrors,
          409: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      await deleteEventAs(deps, actor, request.params.id, { ip: request.ip });
      return reply.code(204).send();
    },
  );

  app.put(
    '/events/:id/template',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: "Upload the event's own travel authorization template (the previous is kept)",
        consumes: ['multipart/form-data'],
        params: eventIdParamsSchema,
        body: putEventTemplateBodySchema,
        // 400 codes: invalid_file, file_too_large, file_type_not_allowed. 409: event_cancelled.
        // 429: every upload slot is taken (MAX_CONCURRENT_EVENT_TEMPLATE_UPLOADS).
        response: {
          200: eventFullViewSchema,
          ...oneEventErrors,
          409: errorResponseSchema,
          429: errorResponseSchema,
        },
      },
      // The handler reads the one file part itself, after the permission check; the body schema
      // only documents it. The params are still validated.
      validatorCompiler: ({ httpPart, method, url }) =>
        httpPart === 'body'
          ? (data: unknown) => ({ value: data })
          : zodValidator({ schema: eventIdParamsSchema, httpPart, method, url }),
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const event = await putEventTemplate(
        deps,
        actor,
        request.params.id,
        () => readSingleFile(request, 'event_authorization_template', invalidTemplate),
        { ip: request.ip },
      );
      return reply.code(200).send(event);
    },
  );

  app.get(
    '/events/:id/template',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: "Download the event's travel authorization template, or the default one",
        params: eventIdParamsSchema,
        produces: ['application/pdf'],
        // 404 codes: event_not_found, template_missing.
        response: {
          200: eventTemplateContentSchema,
          400: errorResponseSchema,
          401: errorResponseSchema,
          404: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const fileId = await eventTemplateFileId(db, actor, request.params.id);
      return app.files.sendFile(reply, fileId);
    },
  );

  app.post(
    '/events/:id/seen',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: 'Mark the event as seen by the caller',
        params: eventIdParamsSchema,
        response: {
          204: z.undefined().describe('No content'),
          400: errorResponseSchema,
          401: errorResponseSchema,
          404: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      await markEventSeen(deps, actor, request.params.id);
      return reply.code(204).send();
    },
  );

  // The agenda and the notices (M7-D12, D14)

  app.get(
    '/athletes/:id/events',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: "One athlete's agenda events between two days (at most 62)",
        params: eventIdParamsSchema,
        querystring: agendaQuerySchema,
        // 400 codes: validation_failed, range_too_long. 404: athlete_not_found.
        response: {
          200: athleteAgendaSchema,
          400: errorResponseSchema,
          401: errorResponseSchema,
          404: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      return reply
        .code(200)
        .send(await athleteAgenda(deps, actor, request.params.id, request.query));
    },
  );

  app.get(
    '/me/event-notices',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: 'What the caller has to answer, has not opened and has today, per athlete',
        response: { 200: eventNoticesSchema, 401: errorResponseSchema },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      return reply.code(200).send(await eventNotices(deps, actor));
    },
  );

  // Participations (M7-D5, D6, D7, D9)

  app.post(
    '/events/:id/convocations',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: 'Convoke groups (members today) and athletes to an event',
        params: eventIdParamsSchema,
        body: convocationBodySchema,
        // 400 codes: validation_failed, athlete_not_found, group_not_found. 409: event_cancelled.
        response: { 200: convocationResultSchema, ...oneEventErrors, 409: errorResponseSchema },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const result = await convoke(deps, actor, request.params.id, request.body, {
        ip: request.ip,
      });
      return reply.code(200).send(result);
    },
  );

  app.post(
    '/events/:id/join',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: 'Join an open event for oneself or a linked athlete (answers "Vou")',
        params: eventIdParamsSchema,
        body: eventJoinBodySchema,
        // 404 codes: event_not_found (also an exclusive event), athlete_not_found.
        // 409: event_cancelled, event_started, athlete_inactive.
        response: {
          200: eventParticipationSchema,
          201: eventParticipationSchema,
          ...oneEventErrors,
          409: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const { created, participation } = await joinEvent(
        deps,
        actor,
        request.params.id,
        request.body.athleteId,
      );
      return reply.code(created ? 201 : 200).send(participation);
    },
  );

  app.get(
    '/events/:id/participations',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: 'List the participants: checklist view for management, list view for coaches',
        params: eventIdParamsSchema,
        response: { 200: participantListSchema, ...oneEventErrors },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      return reply.code(200).send(await listParticipants(deps, actor, request.params.id));
    },
  );

  app.delete(
    '/events/:id/participations/:participationId',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: 'Remove an athlete from an event',
        params: eventParticipationParamsSchema,
        // 404 codes: event_not_found, participation_not_found.
        // 409: event_cancelled, participation_has_records.
        response: {
          204: z.undefined().describe('No content'),
          ...oneEventErrors,
          409: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      await removeParticipation(deps, actor, request.params.id, request.params.participationId, {
        ip: request.ip,
      });
      return reply.code(204).send();
    },
  );

  app.put(
    '/participations/:id/rsvp',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: 'Answer "Vou" or "Não vou" for a participation',
        params: participationIdParamsSchema,
        body: rsvpBodySchema,
        // 404 codes: participation_not_found, event_not_found. 409: event_cancelled, event_started.
        response: { 200: eventParticipationSchema, ...oneEventErrors, 409: errorResponseSchema },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const participation = await answerRsvp(deps, actor, request.params.id, request.body, {
        ip: request.ip,
      });
      return reply.code(200).send(participation);
    },
  );

  app.put(
    '/participations/:id/disciplines',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: 'Set the disciplines of a participation, with warnings that never block',
        params: participationIdParamsSchema,
        body: participationDisciplinesBodySchema,
        // 400 codes: validation_failed, discipline_not_found.
        // 409: event_cancelled, discipline_inactive.
        response: {
          200: participationDisciplinesSchema,
          ...oneEventErrors,
          409: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const result = await setParticipationDisciplines(
        deps,
        actor,
        request.params.id,
        request.body.disciplineIds,
      );
      return reply.code(200).send(result);
    },
  );

  return Promise.resolve();
};
