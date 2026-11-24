import type { z } from 'zod';

/**
 * Rejects the null character in a string schema: Postgres text cannot store it, so it would
 * reach the database and answer 500. Keeps the schema's own constraints in the OpenAPI spec.
 */
export const noNul = <T extends z.ZodString>(schema: T) =>
  schema.refine((value) => !value.includes('\u0000'), 'must not contain a null character');
