import cookie from '@fastify/cookie';
import helmet from '@fastify/helmet';
import swagger from '@fastify/swagger';
import scalar from '@scalar/fastify-api-reference';
import Fastify, { type FastifyInstance, type FastifyRequest } from 'fastify';
import {
  jsonSchemaTransform,
  jsonSchemaTransformObject,
  serializerCompiler,
  validatorCompiler,
} from 'fastify-type-provider-zod';
import type { AppConfig } from './config/env.js';
import type { Db } from './db/client.js';
import { registerErrorHandling } from './http/errors.js';
import { listNullInNullableEnums } from './http/openapi-nullable-enums.js';
import { registerOriginCheck } from './http/origin-check.js';
import { athletesRoutes } from './modules/athletes/athletes.routes.js';
import { attendanceRoutes } from './modules/attendance/attendance.routes.js';
import { frequencyRoutes } from './modules/attendance/frequency.routes.js';
import { monthsRoutes } from './modules/attendance/months.routes.js';
import {
  monthlyEmailPlugin,
  type CronEngine,
} from './modules/attendance/monthly-email.scheduler.js';
import { justificationsRoutes } from './modules/attendance/justifications.routes.js';
import { auditRoutes } from './modules/audit/audit.routes.js';
import { chatRoutes } from './modules/chat/chat.routes.js';
import { catalogsRoutes } from './modules/catalogs/catalogs.routes.js';
import { documentsRoutes } from './modules/documents/documents.routes.js';
import { authPlugin } from './modules/auth/auth.plugin.js';
import { authRoutes } from './modules/auth/auth.routes.js';
import { calendarRoutes } from './modules/calendar/calendar.routes.js';
import type { EmailDriver } from './modules/email/email.drivers.js';
import { emailPlugin } from './modules/email/email.plugin.js';
import { enrollmentsRoutes } from './modules/enrollments/enrollments.routes.js';
import { SubmissionSlots } from './modules/enrollments/enrollments.upload.js';
import { eventsRoutes } from './modules/events/events.routes.js';
import { inventoryRoutes } from './modules/inventory/inventory.routes.js';
import { marksRoutes } from './modules/marks/marks.routes.js';
import { postsRoutes } from './modules/posts/posts.routes.js';
import { resultsRoutes } from './modules/results/results.routes.js';
import { travelAuthorizationsRoutes } from './modules/travel-authorizations/travel-authorizations.routes.js';
import { filesPlugin } from './modules/files/files.plugin.js';
import { siteImagePurgePlugin } from './modules/files/files.purge.js';
import { publicRoutes } from './modules/public/public.routes.js';
import { createSiteRevalidator } from './modules/site/revalidate.js';
import { siteRoutes } from './modules/site/site.routes.js';
import { groupsRoutes } from './modules/groups/groups.routes.js';
import { healthRoutes } from './modules/health/health.routes.js';
import { assignmentsRoutes } from './modules/trainings/assignments.routes.js';
import { feedbackRoutes } from './modules/trainings/feedback.routes.js';
import { trainingsRoutes } from './modules/trainings/trainings.routes.js';
import { settingsRoutes } from './modules/settings/settings.routes.js';
import { ownPhotoRoutes } from './modules/users/own-photo.routes.js';
import { MAX_CONCURRENT_PHOTO_UPLOADS } from './modules/users/own-photo.upload.js';
import { usersRoutes } from './modules/users/users.routes.js';

/**
 * The longest a client may take to send a whole request (Node's `requestTimeout`; Fastify's
 * default is 0, no limit). It bounds how long a client that stops sending mid-upload holds one of
 * the few public enrollment slots (MAX_CONCURRENT_SUBMISSIONS): three such clients would otherwise
 * block enrollment until a restart. Three minutes, because a legitimate 30 MB upload on a slow
 * mobile network can take more than one. It only limits receiving the request: once the request
 * has arrived whole, the response (a streamed file download included) takes as long as it needs.
 */
export const REQUEST_TIMEOUT_MS = 180_000;

export interface AppDeps {
  config: AppConfig;
  db: Db;
  /**
   * Tests only: a fake email driver, a faster poll, or `worker: false` to leave the outbox worker
   * off, so rows stay `queued` and a test can read the outbox without the worker changing it.
   * Production never sets it.
   */
  email?: { driver?: EmailDriver; intervalMs?: number; worker?: boolean };
  /** Tests only: a fake cron engine, so a test fires the scheduler's ticks itself. */
  scheduler?: { cron: CronEngine };
  /** Tests only: where the logger writes, so a test can check what reaches the log. */
  logStream?: NodeJS.WritableStream;
  /** Tests only: a fixed clock for the date rules and the scheduler. */
  now?: () => Date;
  /** Tests only: a shorter request timeout than REQUEST_TIMEOUT_MS. */
  requestTimeoutMs?: number;
  /** Tests only: how often Node looks for expired requests (its default is 30 s). */
  connectionsCheckingIntervalMs?: number;
  /** Tests only: a shorter timeout for the site revalidation webhook (default 3 s). */
  siteRevalidateTimeoutMs?: number;
}

/** Builds the Fastify app without listening, so tests can use `inject`. */
export async function buildApp({
  config,
  db,
  email,
  scheduler,
  logStream,
  now = () => new Date(),
  requestTimeoutMs = REQUEST_TIMEOUT_MS,
  connectionsCheckingIntervalMs,
  siteRevalidateTimeoutMs,
}: AppDeps): Promise<FastifyInstance> {
  const app = Fastify({
    logger:
      config.logLevel === 'fatal'
        ? false
        : {
            level: config.logLevel,
            ...(logStream ? { stream: logStream } : {}),
            // Fastify's request line without the query string: searches carry CPFs and emails.
            serializers: {
              req: (request: FastifyRequest) => ({
                method: request.method,
                url: request.url.split('?')[0],
                host: request.host,
                remoteAddress: request.ip,
              }),
            },
          },
    // Only the proxy range may set X-Forwarded-For; any other peer keeps its socket IP.
    trustProxy: config.trustedProxyCidr ?? false,
    // Also given to Node's createServer: on Node 24 a requestTimeout set on the server after it
    // was created (which is all Fastify's own option does) never expires a request.
    requestTimeout: requestTimeoutMs,
    http: {
      requestTimeout: requestTimeoutMs,
      ...(connectionsCheckingIntervalMs === undefined
        ? {}
        : { connectionsCheckingInterval: connectionsCheckingIntervalMs }),
    },
  });
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  registerErrorHandling(app);

  await app.register(helmet);
  await app.register(swagger, {
    openapi: {
      info: { title: 'Escolinha JP API', version: config.appVersion },
    },
    transform: jsonSchemaTransform,
    // Schemas with `.meta({ id })` (the shared error body) become named components. Only the
    // document changes: requests are validated and responses serialized from the Zod schemas.
    transformObject: (document) => listNullInNullableEnums(jsonSchemaTransformObject(document)),
  });
  app.get('/api/openapi.json', { schema: { hide: true } }, () => app.swagger());
  if (config.appEnv !== 'production') {
    await app.register(scalar, {
      routePrefix: '/api/docs',
      configuration: { url: '/api/openapi.json' },
    });
  }

  // Order matters: the Origin check rejects a forged request before the session is even read.
  registerOriginCheck(app, config.appUrl);
  await app.register(cookie);
  await app.register(authPlugin, { db, config, now });
  await app.register(emailPlugin, {
    db,
    config,
    driver: email?.driver,
    intervalMs: email?.intervalMs,
    startWorker: email?.worker,
  });
  await app.register(filesPlugin, { db, config });
  await app.register(monthlyEmailPlugin, {
    db,
    enabled: config.schedulerEnabled,
    now,
    cron: scheduler?.cron,
  });
  await app.register(siteImagePurgePlugin, {
    db,
    config,
    enabled: config.schedulerEnabled,
    now,
    cron: scheduler?.cron,
  });

  await app.register(healthRoutes, {
    prefix: '/api',
    db,
    version: config.appVersion,
    commit: config.commit,
  });
  await app.register(authRoutes, { prefix: '/api', db, config, now });
  await app.register(usersRoutes, { prefix: '/api', db });
  await app.register(auditRoutes, { prefix: '/api', db });
  await app.register(catalogsRoutes, { prefix: '/api', db });
  await app.register(enrollmentsRoutes, { prefix: '/api', db, now });
  // One counter per app for every photo of a person: the memory it protects is this process's.
  const photoSlots = new SubmissionSlots(MAX_CONCURRENT_PHOTO_UPLOADS);
  await app.register(ownPhotoRoutes, { prefix: '/api', db, photoSlots });
  await app.register(athletesRoutes, { prefix: '/api', db, now, photoSlots });
  await app.register(documentsRoutes, { prefix: '/api', db, now });
  await app.register(groupsRoutes, { prefix: '/api', db, now });
  await app.register(trainingsRoutes, { prefix: '/api', db, now });
  await app.register(assignmentsRoutes, { prefix: '/api', db, now });
  await app.register(feedbackRoutes, { prefix: '/api', db, now });
  await app.register(chatRoutes, { prefix: '/api', db, now });
  await app.register(attendanceRoutes, { prefix: '/api', db, now });
  await app.register(justificationsRoutes, { prefix: '/api', db, now });
  await app.register(frequencyRoutes, { prefix: '/api', db, now });
  await app.register(monthsRoutes, { prefix: '/api', db, now });
  const siteRevalidator = createSiteRevalidator({
    config: config.siteRevalidate,
    log: app.log,
    timeoutMs: siteRevalidateTimeoutMs,
  });
  app.addHook('onClose', () => {
    siteRevalidator.close?.();
  });

  await app.register(settingsRoutes, { prefix: '/api', db, siteRevalidator });
  await app.register(eventsRoutes, { prefix: '/api', db, now, siteRevalidator });
  await app.register(travelAuthorizationsRoutes, { prefix: '/api', db, now });
  await app.register(resultsRoutes, { prefix: '/api', db, now });
  await app.register(marksRoutes, { prefix: '/api', db, now });
  await app.register(calendarRoutes, { prefix: '/api', db, config, now });
  await app.register(postsRoutes, { prefix: '/api', db, now, siteRevalidator });
  await app.register(inventoryRoutes, { prefix: '/api', db, now });
  await app.register(siteRoutes, { prefix: '/api', db, now, siteRevalidator });
  await app.register(publicRoutes, {
    prefix: '/api',
    db,
    now,
    trustedProxyCidr: config.trustedProxyCidr,
  });
  return app;
}
