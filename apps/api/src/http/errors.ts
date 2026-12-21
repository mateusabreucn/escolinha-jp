import { DrizzleQueryError } from 'drizzle-orm/errors';
import type { FastifyError, FastifyInstance } from 'fastify';
import { hasZodFastifySchemaValidationErrors } from 'fastify-type-provider-zod';
import { z } from 'zod';

/**
 * The one error body every route returns (M3-D15): `code` is English snake_case for the panel to
 * branch on, `message` is pt-BR for the panel to show. Declare it for every error status a route
 * can answer: `response: { 401: errorResponseSchema, ... }`.
 */
export const errorResponseSchema = z
  .object({
    error: z.object({
      code: z
        .string()
        .describe(
          'English snake_case, such as unauthorized or rate_limited. Every route that needs a ' +
            'session answers 403 password_expired while the password has expired, except ' +
            'GET /auth/me, POST /auth/password/change, POST /auth/logout and the own session routes.',
        ),
      message: z.string().describe('pt-BR message the panel can show as is'),
    }),
  })
  .meta({ id: 'ErrorResponse' });

export type ErrorResponse = z.infer<typeof errorResponseSchema>;

export function errorBody(code: string, message: string): ErrorResponse {
  return { error: { code, message } };
}

/**
 * Throw from a service or hook; the app's error handler turns it into the shared body. The
 * message reaches the user, so it never carries a password, token or personal value.
 */
export class HttpError extends Error {
  constructor(
    readonly statusCode: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'HttpError';
  }

  body(): ErrorResponse {
    return errorBody(this.code, this.message);
  }
}

export const unauthorized = (code = 'unauthorized', message = 'Faça login para continuar.') =>
  new HttpError(401, code, message);

export const forbidden = (code = 'forbidden', message = 'Você não tem permissão para isso.') =>
  new HttpError(403, code, message);

export const notFound = (code = 'not_found', message = 'Não encontrado.') =>
  new HttpError(404, code, message);

export const rateLimited = (
  code = 'rate_limited',
  message = 'Muitas tentativas. Aguarde alguns minutos e tente novamente.',
) => new HttpError(429, code, message);

/**
 * What the log may hold about an unexpected error. A failed Drizzle query carries its bound
 * parameters (emails, names) in `message` and `params`, and the Postgres cause may quote values in
 * `detail`: keep the SQL text and the cause's message and code only.
 */
export function loggableError(error: unknown): unknown {
  if (!(error instanceof DrizzleQueryError)) return error;
  const cause = error.cause instanceof Error ? error.cause : undefined;
  return {
    type: 'DrizzleQueryError',
    message: `Failed query: ${error.query}`,
    // The stack starts with the (multi-line) message: keep only the frames.
    stack: error.stack
      ?.split('\n')
      .filter((line) => line.trimStart().startsWith('at '))
      .join('\n'),
    cause: cause && {
      type: cause.name,
      message: cause.message,
      code: (cause as { code?: unknown }).code,
    },
  };
}

const VALIDATION_MESSAGE = 'Dados inválidos. Revise os campos e tente novamente.';
const INTERNAL_MESSAGE = 'Algo deu errado. Tente novamente em instantes.';

/** Answers every error and unknown route with the shared body, so no route invents its own. */
export function registerErrorHandling(app: FastifyInstance): void {
  app.setErrorHandler((error: FastifyError | HttpError, request, reply) => {
    if (error instanceof HttpError) {
      return reply.code(error.statusCode).send(error.body());
    }
    if (hasZodFastifySchemaValidationErrors(error) || error.validation) {
      return reply.code(400).send(errorBody('validation_failed', VALIDATION_MESSAGE));
    }
    const status = error.statusCode ?? 500;
    if (status >= 400 && status < 500) {
      // Fastify's own client errors (malformed JSON, body too large, wrong content type).
      return reply.code(status).send(errorBody('bad_request', VALIDATION_MESSAGE));
    }
    request.log.error({ err: loggableError(error) }, 'request failed');
    return reply.code(500).send(errorBody('internal_error', INTERNAL_MESSAGE));
  });

  app.setNotFoundHandler((_request, reply) => reply.code(404).send(notFound().body()));
}
