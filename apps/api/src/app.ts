import helmet from '@fastify/helmet';
import swagger from '@fastify/swagger';
import scalar from '@scalar/fastify-api-reference';
import Fastify, { type FastifyInstance } from 'fastify';
import {
  jsonSchemaTransform,
  serializerCompiler,
  validatorCompiler,
} from 'fastify-type-provider-zod';
import type { AppConfig } from './config/env.js';
import type { Db } from './db/client.js';
import { healthRoutes } from './modules/health/health.routes.js';

export interface AppDeps {
  config: AppConfig;
  db: Db;
}

/** Builds the Fastify app without listening, so tests can use `inject`. */
export async function buildApp({ config, db }: AppDeps): Promise<FastifyInstance> {
  const app = Fastify({
    logger: config.logLevel === 'fatal' ? false : { level: config.logLevel },
    // Only the proxy range may set X-Forwarded-For; any other peer keeps its socket IP.
    trustProxy: config.trustedProxyCidr ?? false,
  });
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  await app.register(helmet);
  await app.register(swagger, {
    openapi: {
      info: { title: 'Escolinha JP API', version: config.appVersion },
    },
    transform: jsonSchemaTransform,
  });
  app.get('/api/openapi.json', { schema: { hide: true } }, () => app.swagger());
  if (config.appEnv !== 'production') {
    await app.register(scalar, {
      routePrefix: '/api/docs',
      configuration: { url: '/api/openapi.json' },
    });
  }

  await app.register(healthRoutes, {
    prefix: '/api',
    db,
    version: config.appVersion,
    commit: config.commit,
  });
  return app;
}
