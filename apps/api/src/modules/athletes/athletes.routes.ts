import {
  validatorCompiler as zodValidator,
  type FastifyPluginAsyncZod,
} from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { Db } from '../../db/client.js';
import { errorResponseSchema } from '../../http/errors.js';
import { requireSession, sessionOf } from '../auth/auth.plugin.js';
import { localDay } from '../../lib/rio-verde-date.js';
import { SubmissionSlots } from '../enrollments/enrollments.upload.js';
import {
  addModalityBodySchema,
  athleteCbatResponseSchema,
  athleteCbatSchema,
  athleteHistoryQuerySchema,
  athleteHistorySchema,
  athleteIdParamsSchema,
  athleteListQuerySchema,
  athleteListResponseSchema,
  athletePickerQuerySchema,
  athletePickerSchema,
  athleteHealthSchema,
  athleteGuardianParamsSchema,
  athleteModalityParamsSchema,
  athleteProfileResponseSchema,
  athleteProfileSchema,
  athleteSocioeconomicSchema,
  createUpdateAthleteBodySchema,
  guardianLinkResultSchema,
  guardianListResponseSchema,
  guardianSchema,
  linkGuardianBodySchema,
  loginInviteResultSchema,
  updateGuardianBodySchema,
  updateAthleteCbatBodySchema,
  putAthleteHealthBodySchema,
  putAthleteSocioeconomicBodySchema,
  setLevelBodySchema,
  setStatusBodySchema,
} from './athletes.schemas.js';
import { getAthleteCbat, updateAthleteCbat } from './athletes.cbat.service.js';
import {
  inviteAthlete,
  inviteGuardian,
  linkGuardian,
  listAthleteGuardians,
  unlinkGuardian,
  updateAthleteGuardian,
} from './athletes.guardians.service.js';
import {
  addAthleteModality,
  athleteHistory,
  athletePhotoFileId,
  endAthleteModalityToday,
  getAthlete,
  getAthleteHealth,
  getAthleteSocioeconomic,
  listAthletes,
  pickAthletes,
  putAthleteHealth,
  putAthletePhoto,
  putAthleteSocioeconomic,
  setAthleteLevel,
  setAthleteStatus,
  updateAthleteProfile,
  type AthletesDeps,
} from './athletes.service.js';
import { photoContentSchema, putPhotoBodySchema } from '../users/own-photo.schemas.js';
import { readPhoto } from '../users/own-photo.upload.js';
import { athleteLoansListResponseSchema } from '../inventory/inventory.schemas.js';
import { listAthleteLoans } from '../inventory/loans.service.js';

export interface AthletesRoutesOptions {
  db: Db;
  /** The clock for the category's reference year and today's date; tests pass a fixed one. */
  now: () => Date;
  /** The same counter `PUT /me/photo` takes its slots from. */
  photoSlots: SubmissionSlots;
}

/** Every refusal a route on one athlete can answer; each route adds its own 2xx and 409. */
const athleteErrors = {
  400: errorResponseSchema,
  401: errorResponseSchema,
  403: errorResponseSchema,
  404: errorResponseSchema,
};

/**
 * The athlete profile (M4 spec §5, M4-D14 to D16): the list, personal and sport data, locked
 * fields, level, modalities, status and history; and the sensitive tiers, each on its own route
 * (M4-D15): health, socioeconomic data and the photo; guardians and login invites (M4-D8 to D10,
 * M4-D24). Every route needs a session; the service checks
 * `can()` on the loaded athlete. Non-GET requests also pass the Origin check (M3-D4).
 */
export const athletesRoutes: FastifyPluginAsyncZod<AthletesRoutesOptions> = (
  app,
  { db, now, photoSlots },
) => {
  const deps: AthletesDeps = {
    db,
    now,
    files: app.files,
    photoSlots,
  };
  const updateBodySchema = createUpdateAthleteBodySchema(() => localDay(now()));

  // Minors' personal, health and socioeconomic data: never stored by a browser or proxy cache.
  // The photo keeps the `private, no-store` that sendFile sets.
  app.addHook('onSend', (_request, reply, payload, done) => {
    if (!reply.hasHeader('cache-control')) reply.header('cache-control', 'no-store');
    done(null, payload);
  });

  app.get(
    '/athletes',
    {
      onRequest: requireSession,
      schema: {
        tags: ['athletes'],
        summary: 'List athletes with the computed category; a coach gets coached athletes only',
        querystring: athleteListQuerySchema,
        response: {
          200: athleteListResponseSchema,
          400: errorResponseSchema,
          401: errorResponseSchema,
          403: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      return reply.code(200).send(await listAthletes(deps, actor, request.query));
    },
  );

  app.get(
    '/athletes/picker',
    {
      onRequest: requireSession,
      schema: {
        tags: ['athletes'],
        summary: 'Find active and on-leave athletes to add to a group',
        querystring: athletePickerQuerySchema,
        response: {
          200: athletePickerSchema,
          400: errorResponseSchema,
          401: errorResponseSchema,
          403: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      return reply.code(200).send(await pickAthletes(deps, actor, request.query));
    },
  );

  app.get(
    '/athletes/:id',
    {
      onRequest: requireSession,
      schema: {
        tags: ['athletes'],
        summary: "Get an athlete's personal and sport data; a coach gets the coach profile",
        params: athleteIdParamsSchema,
        response: { 200: athleteProfileResponseSchema, ...athleteErrors },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      return reply.code(200).send(await getAthlete(deps, actor, request.params.id));
    },
  );

  app.patch(
    '/athletes/:id',
    {
      onRequest: requireSession,
      schema: {
        tags: ['athletes'],
        summary: "Update an athlete's personal data (CPF and birth date: management only)",
        params: athleteIdParamsSchema,
        body: updateBodySchema,
        // 403 codes: forbidden, locked_field. 409: cpf_in_use.
        response: { 200: athleteProfileSchema, ...athleteErrors, 409: errorResponseSchema },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const profile = await updateAthleteProfile(deps, actor, request.params.id, request.body, {
        ip: request.ip,
      });
      return reply.code(200).send(profile);
    },
  );

  app.put(
    '/athletes/:id/level',
    {
      onRequest: requireSession,
      schema: {
        tags: ['athletes'],
        summary: "Set an athlete's technical level, keeping its history",
        params: athleteIdParamsSchema,
        body: setLevelBodySchema,
        response: { 200: athleteProfileSchema, ...athleteErrors },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const profile = await setAthleteLevel(
        deps,
        actor,
        request.params.id,
        request.body.technicalLevelId,
        { ip: request.ip },
      );
      return reply.code(200).send(profile);
    },
  );

  app.post(
    '/athletes/:id/modalities',
    {
      onRequest: requireSession,
      schema: {
        tags: ['athletes'],
        summary: 'Start a modality for an athlete today',
        params: athleteIdParamsSchema,
        body: addModalityBodySchema,
        // 409: modality_already_active.
        response: { 201: athleteProfileSchema, ...athleteErrors, 409: errorResponseSchema },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const profile = await addAthleteModality(
        deps,
        actor,
        request.params.id,
        request.body.modalityId,
        { ip: request.ip },
      );
      return reply.code(201).send(profile);
    },
  );

  app.post(
    '/athletes/:id/modalities/:modalityId/end',
    {
      onRequest: requireSession,
      schema: {
        tags: ['athletes'],
        summary: "End an athlete's current modality today, keeping its history",
        params: athleteModalityParamsSchema,
        // 404 codes: not_found (the athlete), modality_not_active.
        response: { 200: athleteProfileSchema, ...athleteErrors },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const profile = await endAthleteModalityToday(
        deps,
        actor,
        request.params.id,
        request.params.modalityId,
        { ip: request.ip },
      );
      return reply.code(200).send(profile);
    },
  );

  app.put(
    '/athletes/:id/status',
    {
      onRequest: requireSession,
      schema: {
        tags: ['athletes'],
        summary: "Set an athlete's status (active, on leave, inactive)",
        params: athleteIdParamsSchema,
        body: setStatusBodySchema,
        response: { 200: athleteProfileSchema, ...athleteErrors },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const profile = await setAthleteStatus(deps, actor, request.params.id, request.body.status, {
        ip: request.ip,
      });
      return reply.code(200).send(profile);
    },
  );

  app.get(
    '/athletes/:id/health',
    {
      onRequest: requireSession,
      schema: {
        tags: ['athletes'],
        summary: "Get an athlete's health data (blood type, allergies, notes, emergency contact)",
        params: athleteIdParamsSchema,
        response: { 200: athleteHealthSchema, ...athleteErrors },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      return reply.code(200).send(await getAthleteHealth(deps, actor, request.params.id));
    },
  );

  app.put(
    '/athletes/:id/health',
    {
      onRequest: requireSession,
      schema: {
        tags: ['athletes'],
        summary: "Replace an athlete's health data",
        params: athleteIdParamsSchema,
        body: putAthleteHealthBodySchema,
        response: { 200: athleteHealthSchema, ...athleteErrors },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const health = await putAthleteHealth(deps, actor, request.params.id, request.body, {
        ip: request.ip,
      });
      return reply.code(200).send(health);
    },
  );

  app.get(
    '/athletes/:id/socioeconomic',
    {
      onRequest: requireSession,
      schema: {
        tags: ['athletes'],
        summary: "Get an athlete's socioeconomic data (never coaches)",
        params: athleteIdParamsSchema,
        response: { 200: athleteSocioeconomicSchema, ...athleteErrors },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      return reply.code(200).send(await getAthleteSocioeconomic(deps, actor, request.params.id));
    },
  );

  app.put(
    '/athletes/:id/socioeconomic',
    {
      onRequest: requireSession,
      schema: {
        tags: ['athletes'],
        summary: "Replace an athlete's socioeconomic data",
        params: athleteIdParamsSchema,
        body: putAthleteSocioeconomicBodySchema,
        response: { 200: athleteSocioeconomicSchema, ...athleteErrors },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const data = await putAthleteSocioeconomic(deps, actor, request.params.id, request.body, {
        ip: request.ip,
      });
      return reply.code(200).send(data);
    },
  );

  app.get(
    '/athletes/:id/cbat',
    {
      onRequest: requireSession,
      schema: {
        tags: ['athletes'],
        summary: "Get an athlete's CBAt data; a coach gets it without the SUS card number",
        params: athleteIdParamsSchema,
        response: { 200: athleteCbatResponseSchema, ...athleteErrors },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      return reply.code(200).send(await getAthleteCbat(deps, actor, request.params.id));
    },
  );

  app.patch(
    '/athletes/:id/cbat',
    {
      onRequest: requireSession,
      schema: {
        tags: ['athletes'],
        summary: "Update an athlete's CBAt number, inscription validity and SUS card number",
        params: athleteIdParamsSchema,
        body: updateAthleteCbatBodySchema,
        // 400 codes: validation_failed, invalid_sus_card. 409: cbat_number_taken.
        response: { 200: athleteCbatSchema, ...athleteErrors, 409: errorResponseSchema },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const cbat = await updateAthleteCbat(deps, actor, request.params.id, request.body, {
        ip: request.ip,
      });
      return reply.code(200).send(cbat);
    },
  );

  app.put(
    '/athletes/:id/photo',
    {
      onRequest: requireSession,
      schema: {
        tags: ['athletes'],
        summary: "Set an athlete's photo (the previous file is kept)",
        consumes: ['multipart/form-data'],
        params: athleteIdParamsSchema,
        body: putPhotoBodySchema,
        // 400 codes: invalid_photo, file_too_large, file_type_not_allowed. 429: every upload
        // slot is taken (MAX_CONCURRENT_PHOTO_UPLOADS).
        response: {
          204: z.undefined().describe('No content'),
          ...athleteErrors,
          429: errorResponseSchema,
        },
      },
      // The handler reads the one file part itself, after the permission check; the body schema
      // only documents it. The params (the only other part) are still validated.
      validatorCompiler: ({ httpPart, method, url }) =>
        httpPart === 'body'
          ? (data: unknown) => ({ value: data })
          : zodValidator({ schema: athleteIdParamsSchema, httpPart, method, url }),
    },
    async (request, reply) => {
      const { actor, reloadActor } = sessionOf(request);
      await putAthletePhoto(deps, actor, request.params.id, () => readPhoto(request), reloadActor, {
        ip: request.ip,
      });
      return reply.code(204).send();
    },
  );

  app.get(
    '/athletes/:id/photo',
    {
      onRequest: requireSession,
      schema: {
        tags: ['athletes'],
        summary: "Download an athlete's photo",
        params: athleteIdParamsSchema,
        produces: ['image/jpeg', 'image/png', 'image/webp'],
        // 404 codes: not_found (the athlete), photo_not_found.
        response: { 200: photoContentSchema, ...athleteErrors },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const fileId = await athletePhotoFileId(deps, actor, request.params.id);
      return app.files.sendFile(reply, fileId);
    },
  );

  app.get(
    '/athletes/:id/history',
    {
      onRequest: requireSession,
      schema: {
        tags: ['athletes'],
        summary: 'List the audit history of an athlete, its person and guardian links',
        params: athleteIdParamsSchema,
        querystring: athleteHistoryQuerySchema,
        response: { 200: athleteHistorySchema, ...athleteErrors },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      return reply
        .code(200)
        .send(await athleteHistory(deps, actor, request.params.id, request.query));
    },
  );

  // Guardians (M4-D8, M4-D9, M4-D10) and the adult athlete's own invite (M4-D24). Writes are
  // management and admin only: anyone else gets 403 for every athlete id.

  app.get(
    '/athletes/:id/guardians',
    {
      onRequest: requireSession,
      schema: {
        tags: ['athletes'],
        summary: "List an athlete's guardians; a coach gets names and phones only",
        params: athleteIdParamsSchema,
        response: { 200: guardianListResponseSchema, ...athleteErrors },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      return reply.code(200).send(await listAthleteGuardians(deps, actor, request.params.id));
    },
  );

  app.post(
    '/athletes/:id/guardians',
    {
      onRequest: requireSession,
      schema: {
        tags: ['athletes'],
        summary: 'Link a guardian to an athlete by CPF (an existing person is never overwritten)',
        params: athleteIdParamsSchema,
        body: linkGuardianBodySchema,
        // 400 codes: validation_failed, self_guardian. 409: already_linked, link_conflict.
        response: { 201: guardianLinkResultSchema, ...athleteErrors, 409: errorResponseSchema },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const result = await linkGuardian(deps, actor, request.params.id, request.body, {
        ip: request.ip,
      });
      return reply.code(201).send(result);
    },
  );

  app.patch(
    '/athletes/:id/guardians/:personId',
    {
      onRequest: requireSession,
      schema: {
        tags: ['athletes'],
        summary: "Change a guardian's relationship, primary flag, contact email or phone",
        params: athleteGuardianParamsSchema,
        body: updateGuardianBodySchema,
        // 404 codes: not_found (the athlete), guardian_not_found. 409: link_conflict.
        response: { 200: guardianSchema, ...athleteErrors, 409: errorResponseSchema },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const guardian = await updateAthleteGuardian(
        deps,
        actor,
        request.params.id,
        request.params.personId,
        request.body,
        { ip: request.ip },
      );
      return reply.code(200).send(guardian);
    },
  );

  app.delete(
    '/athletes/:id/guardians/:personId',
    {
      onRequest: requireSession,
      schema: {
        tags: ['athletes'],
        summary: 'Unlink a guardian from an athlete (a minor keeps at least one)',
        params: athleteGuardianParamsSchema,
        // 404 codes: not_found (the athlete), guardian_not_found. 409: last_guardian.
        response: {
          204: z.undefined().describe('No content'),
          ...athleteErrors,
          409: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      await unlinkGuardian(deps, actor, request.params.id, request.params.personId, {
        ip: request.ip,
      });
      return reply.code(204).send();
    },
  );

  app.post(
    '/athletes/:id/guardians/:personId/invite',
    {
      onRequest: requireSession,
      schema: {
        tags: ['athletes'],
        summary: 'Invite a guardian to log in with their contact email, or resend the invite',
        params: athleteGuardianParamsSchema,
        // 404 codes: not_found (the athlete), guardian_not_found. 409: has_login,
        // no_contact_email, email_conflict.
        response: { 200: loginInviteResultSchema, ...athleteErrors, 409: errorResponseSchema },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const result = await inviteGuardian(deps, actor, request.params.id, request.params.personId, {
        ip: request.ip,
      });
      return reply.code(200).send(result);
    },
  );

  app.post(
    '/athletes/:id/invite',
    {
      onRequest: requireSession,
      schema: {
        tags: ['athletes'],
        summary: 'Invite an adult athlete to log in with their contact email, or resend the invite',
        params: athleteIdParamsSchema,
        // 409: athlete_minor, has_login, no_contact_email, email_conflict.
        response: { 200: loginInviteResultSchema, ...athleteErrors, 409: errorResponseSchema },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const result = await inviteAthlete(deps, actor, request.params.id, { ip: request.ip });
      return reply.code(200).send(result);
    },
  );

  app.get(
    '/athletes/:id/loans',
    {
      onRequest: requireSession,
      schema: {
        tags: ['athletes'],
        summary: "List an athlete's uniform loans (staff, self, and linked guardians only)",
        params: athleteIdParamsSchema,
        response: {
          200: athleteLoansListResponseSchema,
          400: errorResponseSchema,
          401: errorResponseSchema,
          404: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const { actor } = sessionOf(request);
      const result = await listAthleteLoans(db, actor, request.params.id);
      return reply.code(200).send(result);
    },
  );

  return Promise.resolve();
};
