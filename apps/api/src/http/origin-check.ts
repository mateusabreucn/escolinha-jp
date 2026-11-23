import type { FastifyInstance } from 'fastify';
import { forbidden } from './errors.js';

const SAFE_METHODS = new Set(['GET', 'HEAD']);

/**
 * CSRF defence on top of SameSite=Strict (M3-D4): a request that can change something must carry
 * an `Origin` equal to the panel's origin (APP_URL), or it gets 403 before any other hook runs.
 * Applied to every non-GET request, not only `/api`, so no path spelling can slip past it.
 */
export function registerOriginCheck(app: FastifyInstance, appUrl: string): void {
  app.addHook('onRequest', (request, _reply, done) => {
    if (SAFE_METHODS.has(request.method) || request.headers.origin === appUrl) {
      done();
      return;
    }
    done(forbidden('forbidden', 'Origem da requisição não permitida.'));
  });
}
