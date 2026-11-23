import { pgEnum } from 'drizzle-orm/pg-core';

/** Stored roles only. `athlete` and `guardian` are derived from related rows, never stored. */
export const roleEnum = pgEnum('role', ['admin', 'management', 'coach']);
export const userStatusEnum = pgEnum('user_status', ['invited', 'active', 'inactive']);
export const tokenTypeEnum = pgEnum('token_type', ['invite', 'password_reset']);
export const sexEnum = pgEnum('sex', ['female', 'male']);
export const emailStatusEnum = pgEnum('email_status', ['queued', 'sent', 'failed', 'suppressed']);
