import { DrizzleQueryError } from 'drizzle-orm/errors';
import { describe, expect, it } from 'vitest';
import {
  errorBody,
  errorResponseSchema,
  forbidden,
  HttpError,
  loggableError,
  notFound,
  rateLimited,
  unauthorized,
} from './errors.js';

describe('shared error shape', () => {
  it('builds the { error: { code, message } } body', () => {
    expect(errorBody('not_found', 'Não encontrado.')).toEqual({
      error: { code: 'not_found', message: 'Não encontrado.' },
    });
  });

  it('accepts the body with the shared schema and strips unknown fields', () => {
    const parsed = errorResponseSchema.parse({
      error: { code: 'forbidden', message: 'Sem permissão.', stack: 'secret' },
      extra: true,
    });
    expect(parsed).toEqual({ error: { code: 'forbidden', message: 'Sem permissão.' } });
  });

  it.each([
    [unauthorized(), 401, 'unauthorized'],
    [forbidden(), 403, 'forbidden'],
    [notFound(), 404, 'not_found'],
    [rateLimited(), 429, 'rate_limited'],
  ])('helper %# answers %i with code %s and a pt-BR message', (error, status, code) => {
    expect(error).toBeInstanceOf(HttpError);
    expect(error.statusCode).toBe(status);
    expect(error.code).toBe(code);
    expect(error.message).not.toBe('');
    expect(error.body()).toEqual({ error: { code, message: error.message } });
  });

  describe('loggableError', () => {
    it('drops the bound parameters of a failed query, keeping the SQL and the cause', () => {
      const cause = Object.assign(new Error('connection refused'), {
        code: 'ECONNREFUSED',
        detail: 'Key (email)=(ana@example.org) already exists.',
      });
      const failed = new DrizzleQueryError(
        'select "id" from "users" where "email" = $1',
        ['ana@example.org'],
        cause,
      );

      const logged = JSON.stringify(loggableError(failed));

      expect(logged).not.toContain('ana@example.org');
      expect(logged).toContain('select \\"id\\" from \\"users\\"');
      expect(logged).toContain('connection refused');
      expect(logged).toContain('ECONNREFUSED');
    });

    it('passes any other error through unchanged', () => {
      const error = new Error('boom');
      expect(loggableError(error)).toBe(error);
    });
  });

  it('lets a route override the code and message', () => {
    const error = unauthorized('invalid_credentials', 'E-mail ou senha incorretos.');
    expect(error.body()).toEqual({
      error: { code: 'invalid_credentials', message: 'E-mail ou senha incorretos.' },
    });
  });
});
