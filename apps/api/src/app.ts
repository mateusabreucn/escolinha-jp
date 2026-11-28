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
import { registerOriginCheck } from './http/origin-check.js';
import { auditRoutes } from './modules/audit/audit.routes.js';
import { catalogsRoutes } from './modules/catalogs/catalogs.routes.js';
import { authPlugin } from './modules/auth/auth.plugin.js';
import { authRoutes } from './modules/auth/auth.routes.js';
import type { EmailDriver } from './modules/email/email.drivers.js';
import { emailPlugin } from './modules/email/email.plugin.js';
import { enrollmentsRoutes } from './modules/enrollments/enrollments.routes.js';
import { filesPlugin } from './modules/files/files.plugin.js';
import { healthRoutes } from './modules/health/health.routes.js';
import { usersRoutes } from './modules/users/users.routes.js';

export interface AppDeps {
  config: AppConfig;
  db: Db;
  /** Tests only: a fake email driver and a faster poll. */
  email?: { driver?: EmailDriver; intervalMs?: number };
  /** Tests only: where the logger writes, so a test can check what reaches the log. */
  logStream?: NodeJS.WritableStream;
  /** Tests only: a fixed clock for the enrollment protocol year and the form's date rules. */
  now?: () => Date;
}

/** Builds the Fastify app without listening, so tests can use `inject`. */
export async function buildApp({
  config,
  db,
  email,
  logStream,
  now = () => new Date(),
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
    // Schemas with `.meta({ id })` (the shared error body) become named components.
    transformObject: jsonSchemaTransformObject,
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
  await app.register(authPlugin, { db, config });
  await app.register(emailPlugin, {
    db,
    config,
    driver: email?.driver,
    intervalMs: email?.intervalMs,
  });
  await app.register(filesPlugin, { db, config });

  await app.register(healthRoutes, {
    prefix: '/api',
    db,
    version: config.appVersion,
    commit: config.commit,
  });
  await app.register(authRoutes, { prefix: '/api', db, config });
  await app.register(usersRoutes, { prefix: '/api', db });
  await app.register(auditRoutes, { prefix: '/api', db });
  await app.register(catalogsRoutes, { prefix: '/api', db });
  await app.register(enrollmentsRoutes, { prefix: '/api', db, now });
  return app;
}
