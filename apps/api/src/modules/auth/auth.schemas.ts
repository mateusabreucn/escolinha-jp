import { STORED_ROLES } from '@escolinha/shared';
import { z } from 'zod';

export const loginBodySchema = z.object({
  /** Compared lower-case and trimmed: `users.email` is stored lower-case. */
  email: z.string().trim().toLowerCase().pipe(z.email().max(254)),
  /** No length rule beyond the maximum here: rules apply when a password is set, not at login. */
  password: z.string().min(1).max(128),
});

export const currentUserSchema = z
  .object({
    id: z.uuid(),
    personId: z.uuid(),
    fullName: z.string(),
    email: z.string(),
    roles: z.array(z.enum(STORED_ROLES)),
    derived: z.object({
      athleteIds: z.array(z.uuid()),
      guardianOfAthleteIds: z.array(z.uuid()),
    }),
  })
  .meta({ id: 'CurrentUser' });

export const ownSessionSchema = z.object({
  id: z.uuid(),
  createdAt: z.iso.datetime(),
  lastUsedAt: z.iso.datetime().nullable(),
  ip: z.string().nullable(),
  userAgent: z.string().nullable(),
  /** True for the session making this request. */
  current: z.boolean(),
});

export const ownSessionListSchema = z.object({ sessions: z.array(ownSessionSchema) });

export const sessionIdParamsSchema = z.object({ id: z.uuid() });

/** A 204. `z.undefined()` is documented as a response with no body. */
export const noContentSchema = z.undefined().describe('No content');
