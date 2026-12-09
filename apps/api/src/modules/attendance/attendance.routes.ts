import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { Db } from '../../db/client.js';
import { errorResponseSchema } from '../../http/errors.js';
import { requireSession, sessionOf } from '../auth/auth.plugin.js';
import { assignmentIdParamsSchema } from '../trainings/assignments.schemas.js';
import {
  addAthleteBodySchema,
  attendanceMarksResultSchema,
  attendanceRecordSchema,
  attendanceSessionSchema,
  eventAttendanceDaysSchema,
  eventAttendanceSessionSchema,
  eventDayParamsSchema,
  eventIdParamsSchema,
  marksBodySchema,
  removeAthleteBodySchema,
  sessionAthleteParamsSchema,
  sessionIdParamsSchema,
} from './attendance.schemas.js';
import {
  addAthlete,
  markRecords,
  openRollCall,
  readRollCall,
  removeAthlete,
  type AttendanceDeps,
} from './attendance.service.js';
import {
  listEventRollCalls,
  openEventRollCall,
  readEventRollCall,
} from './event-attendance.service.js';

export interface AttendanceRoutesOptions {
  db: Db;
  now: () => Date;
}

const tags = ['attendance'];
const noContent = z.undefined().describe('No content');

/** Every refusal of a roll call write: 404 to anyone who does not manage it (M6-D3). */
const writeErrors = {
  400: errorResponseSchema,
  401: errorResponseSchema,
  404: errorResponseSchema,
  409: errorResponseSchema,
};

/**
 * Roll calls (M6 spec §5, M6-D1 to D11; M7-D33). Every route needs a session; the service checks
 * `can()` on the loaded assignment, event or session, and anyone who does not manage the
 * assignment gets 404, the same answer as for one that does not exist. The event day routes
 * answer 404 on an event the caller may not see and 403 to a family that sees it; the session
 * routes answer 404 to anyone who does not manage it. Every write checks that the month of the
 * roll call is open (409 `attendance_month_closed`). Non-GET requests also pass the Origin check.
 */
export const attendanceRoutes: FastifyPluginAsyncZod<AttendanceRoutesOptions> = (
  app,
  { db, now },
) => {
  const deps: AttendanceDeps = { db, now };

  app.post(
    '/assignments/:id/attendance',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: 'Open the roll call of an assignment, freezing the expected list',
        params: assignmentIdParamsSchema,
        // 200: it was open already. 404 assignment_not_found (also to non-managers). 409:
        // attendance_not_open_yet, attendance_month_closed.
        response: { 200: attendanceSessionSchema, 201: attendanceSessionSchema, ...writeErrors },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const { session, created } = await openRollCall(deps, actor, request.params.id, {
        ip: request.ip,
      });
      return reply.code(created ? 201 : 200).send(session);
    },
  );

  app.get(
    '/assignments/:id/attendance',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: 'Read the roll call of an assignment with its records',
        params: assignmentIdParamsSchema,
        // 404: assignment_not_found (also to non-managers), attendance_not_open (managers only).
        response: {
          200: attendanceSessionSchema,
          400: errorResponseSchema,
          401: errorResponseSchema,
          404: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      return reply.code(200).send(await readRollCall(deps, actor, request.params.id));
    },
  );

  const eventReadErrors = {
    400: errorResponseSchema,
    401: errorResponseSchema,
    403: errorResponseSchema,
    404: errorResponseSchema,
  };

  app.get(
    '/events/:id/attendance',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: 'List the days of an event with their roll call summaries',
        params: eventIdParamsSchema,
        // 404 event_not_found.
        response: { 200: eventAttendanceDaysSchema, ...eventReadErrors },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      return reply.code(200).send(await listEventRollCalls(deps, actor, request.params.id));
    },
  );

  app.post(
    '/events/:id/attendance/:date',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: 'Open the roll call of an event day, freezing the expected list',
        params: eventDayParamsSchema,
        // 200: it was open already. 400 date_outside_event. 404 event_not_found. 409:
        // event_cancelled, event_attendance_disabled, attendance_not_open_yet,
        // attendance_month_closed.
        response: {
          200: eventAttendanceSessionSchema,
          201: eventAttendanceSessionSchema,
          ...eventReadErrors,
          409: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const { id, date } = request.params;
      const { session, created } = await openEventRollCall(deps, actor, id, date, {
        ip: request.ip,
      });
      return reply.code(created ? 201 : 200).send(session);
    },
  );

  app.get(
    '/events/:id/attendance/:date',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: 'Read the roll call of an event day with its records',
        params: eventDayParamsSchema,
        // 404: event_not_found, attendance_not_open.
        response: { 200: eventAttendanceSessionSchema, ...eventReadErrors },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const { id, date } = request.params;
      return reply.code(200).send(await readEventRollCall(deps, actor, id, date));
    },
  );

  app.put(
    '/attendance/sessions/:id/records',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: 'Send a batch of roll call marks; the latest tap per athlete wins',
        params: sessionIdParamsSchema,
        body: marksBodySchema,
        // 404 attendance_session_not_found. 409 for the whole batch: attendance_month_closed,
        // and on an event day event_cancelled, event_attendance_disabled.
        response: { 200: attendanceMarksResultSchema, ...writeErrors },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const result = await markRecords(deps, actor, request.params.id, request.body, {
        ip: request.ip,
      });
      return reply.code(200).send(result);
    },
  );

  app.post(
    '/attendance/sessions/:id/athletes',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: 'Add an athlete who was not expected to a roll call, marked present',
        params: sessionIdParamsSchema,
        body: addAthleteBodySchema,
        // 404: attendance_session_not_found, athlete_not_found. 409: athlete_inactive,
        // athlete_already_in_session, attendance_month_closed, and on an event day event_cancelled,
        // event_attendance_disabled.
        response: { 201: attendanceRecordSchema, ...writeErrors },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const record = await addAthlete(deps, actor, request.params.id, request.body.athleteId, {
        ip: request.ip,
      });
      return reply.code(201).send(record);
    },
  );

  app.post(
    '/attendance/sessions/:id/athletes/:athleteId/remove',
    {
      onRequest: requireSession,
      schema: {
        tags,
        summary: 'Remove an athlete from a roll call with a reason',
        params: sessionAthleteParamsSchema,
        body: removeAthleteBodySchema,
        // 204 also when already removed (nothing changes). 404: attendance_session_not_found,
        // athlete_not_in_session. 409 attendance_month_closed, and on a cancelled event day
        // event_cancelled (an event that does not count for attendance still takes the removal).
        response: { 204: noContent, ...writeErrors },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      await removeAthlete(
        deps,
        actor,
        request.params.id,
        request.params.athleteId,
        request.body.reason,
        { ip: request.ip },
      );
      return reply.code(204).send();
    },
  );

  return Promise.resolve();
};
