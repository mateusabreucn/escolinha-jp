import { STORED_ROLES } from '@escolinha/shared';
import { z } from 'zod';
import { noNul } from '../../http/schemas.js';
import { loginEmailSchema } from '../auth/auth.schemas.js';

export const USER_STATUSES = ['invited', 'active', 'inactive'] as const;

const storedRoleSchema = z.enum(STORED_ROLES);

/** Stored roles to hold, each at most once. Order doesn't matter. */
const storedRoleListSchema = z
  .array(storedRoleSchema)
  .max(STORED_ROLES.length)
  .refine((roles) => new Set(roles).size === roles.length, 'each role at most once');

const fullNameSchema = noNul(z.string().trim().min(1).max(200));

export const userSummarySchema = z
  .object({
    id: z.uuid(),
    personId: z.uuid(),
    fullName: z.string(),
    email: z.string(),
    status: z.enum(USER_STATUSES),
    roles: z.array(storedRoleSchema),
    createdAt: z.iso.datetime(),
    lastLoginAt: z.iso.datetime().nullable(),
  })
  .meta({ id: 'UserSummary' });

export const userListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(100_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
  /** Part of the full name or the login email, any case. */
  search: noNul(z.string().trim().max(254)).optional(),
  role: storedRoleSchema.optional(),
  status: z.enum(USER_STATUSES).optional(),
});

export const userListSchema = z
  .object({
    users: z.array(userSummarySchema),
    page: z.number().int(),
    pageSize: z.number().int(),
    /** Users matching the filters, across all pages. */
    total: z.number().int(),
  })
  .meta({ id: 'UserList' });

export const inviteUserBodySchema = z.object({
  fullName: fullNameSchema,
  email: loginEmailSchema,
  roles: storedRoleListSchema,
});

export const updateUserBodySchema = z
  .object({
    fullName: fullNameSchema.optional(),
    /** Accepted only while the user is invited. */
    email: loginEmailSchema.optional(),
  })
  .strict()
  .refine((body) => body.fullName !== undefined || body.email !== undefined, 'nothing to change');

export const setRolesBodySchema = z.object({ roles: storedRoleListSchema });

export const userIdParamsSchema = z.object({ id: z.uuid() });
