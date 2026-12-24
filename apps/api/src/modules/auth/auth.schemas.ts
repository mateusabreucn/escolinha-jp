import { DERIVED_ROLES, STORED_ROLES } from '@escolinha/shared';
import { z } from 'zod';

/** Compared lower-case and trimmed: `users.email` is stored lower-case. */
export const loginEmailSchema = z.string().trim().toLowerCase().pipe(z.email().max(254));

export const loginBodySchema = z.object({
  email: loginEmailSchema,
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
    /**
     * The password has expired (DEV-339): until it is changed, every route except `GET /auth/me`,
     * `POST /auth/password/change`, `POST /auth/logout` and the own session routes answers 403
     * `password_expired`. Always sent, and only after a correct password; optional in the contract
     * only so a user object the panel cached offline before this field existed still fits the type
     * (the panel's follow-up, DEV-348, reads it).
     */
    passwordExpired: z.boolean().optional(),
  })
  .meta({ id: 'CurrentUser' });

/** One athlete whose area the user may open: their own (`self`) or a linked one (`guardian`). */
export const actingForSchema = z
  .object({
    athleteId: z.uuid(),
    fullName: z.string(),
    relation: z.enum(['self', 'guardian']),
  })
  .meta({ id: 'ActingFor' });

/**
 * `GET /auth/me`: the current user plus their derived roles and whose area they may open, for
 * the context switcher (M4-D6). Sorted: `self` first, then by name. The API keeps no "current
 * context": every athlete route checks the athlete id it is given. A coach also gets their
 * `coaches` row id and the number of athletes they coach (M5-D1), never the list; both are
 * null and 0 for anyone without the `coach` role, an ex-coach included.
 */
export const currentUserWithContextsSchema = currentUserSchema
  .extend({
    derivedRoles: z.array(z.enum(DERIVED_ROLES)),
    actingFor: z.array(actingForSchema),
    coachId: z.uuid().nullable(),
    coachedAthleteCount: z.int().min(0),
    /**
     * When the password must be changed (DEV-338); null when no date is stored. Always sent; optional
     * in the contract only so a user object the panel cached offline before this field existed
     * still fits the type (the panel's follow-up, DEV-348, reads it).
     */
    passwordExpiresAt: z.iso.datetime().nullable().optional(),
    /**
     * Whether the person has a photo at `GET /me/photo` (DEV-356), so the panel never asks for one
     * that does not exist. Always sent; optional in the contract for the same reason as above.
     */
    hasPhoto: z.boolean().optional(),
  })
  .meta({ id: 'CurrentUserWithContexts' });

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

/**
 * The raw invite or reset token, read by the panel from the URL fragment (M3-D7). Any non-empty
 * string up to the maximum is accepted here, so a malformed token gets the same `invalid_token`
 * answer as an unknown one.
 */
const userTokenSchema = z.string().min(1).max(512);

/**
 * A password being set. The rule itself (`passwordProblem` in `@escolinha/shared`) runs in the
 * service, so every refusal answers 400 `weak_password` with a pt-BR message naming what is
 * missing. Here only a bound: far beyond any typed password is a malformed body.
 */
const newPasswordBodySchema = z.string().max(4096);

export const acceptInviteBodySchema = z.object({
  token: userTokenSchema,
  password: newPasswordBodySchema,
});

export const forgotPasswordBodySchema = z.object({ email: loginEmailSchema });

export const resetPasswordBodySchema = z.object({
  token: userTokenSchema,
  password: newPasswordBodySchema,
});

/**
 * `POST /auth/password/change`. The current password has the login bound; the new one only a
 * bound here, because the rule runs in the service and answers 400 `weak_password` (as reset).
 */
export const changePasswordBodySchema = z.object({
  currentPassword: z.string().min(1).max(128),
  newPassword: newPasswordBodySchema,
});

export const changePasswordResponseSchema = z
  .object({ passwordExpiresAt: z.iso.datetime() })
  .meta({ id: 'PasswordChanged' });
