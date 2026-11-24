import { z } from 'zod';
import { noNul } from '../../http/schemas.js';

/** An opaque cursor: the base64url of the last row's id. Anything else is a 400. */
export function encodeCursor(id: number): string {
  return Buffer.from(String(id), 'utf8').toString('base64url');
}

/** The row id inside a cursor, or null when it is not one this API issued. */
export function decodeCursor(cursor: string): number | null {
  const text = Buffer.from(cursor, 'base64url').toString('utf8');
  if (!/^[1-9][0-9]{0,15}$/.test(text)) return null;
  return Number(text);
}

const filterTextSchema = noNul(z.string().trim().min(1).max(64));

const filterFields = {
  /** The user who made the change. */
  actor: z.uuid().optional(),
  entity: filterTextSchema.optional(),
  action: filterTextSchema.optional(),
  /** First day to include, `YYYY-MM-DD`, in Brasília time. */
  from: z.iso.date().optional(),
  /** Last day to include, `YYYY-MM-DD`, in Brasília time. */
  to: z.iso.date().optional(),
};

const rangeIsOrdered = (query: { from?: string | undefined; to?: string | undefined }) =>
  query.from === undefined || query.to === undefined || query.from <= query.to;

/** Filters shared by the list and the CSV export. */
export const auditFilterQuerySchema = z
  .object(filterFields)
  .refine(rangeIsOrdered, 'from must not be after to');

export const auditListQuerySchema = z
  .object({
    ...filterFields,
    limit: z.coerce.number().int().min(1).max(100).default(25),
    cursor: z
      .string()
      .max(24)
      .refine((cursor) => decodeCursor(cursor) !== null, 'invalid cursor')
      .optional(),
  })
  .refine(rangeIsOrdered, 'from must not be after to');

export type AuditFilterQuery = z.infer<typeof auditFilterQuerySchema>;
export type AuditListQuery = z.infer<typeof auditListQuerySchema>;

const changedFieldSchema = z.object({
  field: z.string(),
  kind: z.literal('changed'),
  before: z.unknown(),
  after: z.unknown(),
});

/** A sensitive field: its name only, never a value. */
const redactedFieldSchema = z.object({ field: z.string(), kind: z.literal('redacted') });

export const auditChangeSchema = z.discriminatedUnion('kind', [
  changedFieldSchema,
  redactedFieldSchema,
]);

export const auditEntrySchema = z
  .object({
    id: z.number().int(),
    createdAt: z.iso.datetime(),
    action: z.string(),
    entity: z.string(),
    entityId: z.string().nullable(),
    /** `null` for a system action (the bootstrap seed). */
    actor: z.object({ userId: z.uuid(), fullName: z.string() }).nullable(),
    ip: z.string().nullable(),
    changes: z.array(auditChangeSchema),
  })
  .meta({ id: 'AuditEntry' });

export const auditListSchema = z
  .object({
    entries: z.array(auditEntrySchema),
    /** Pass as `cursor` for the next (older) page; `null` on the last page. */
    nextCursor: z.string().nullable(),
  })
  .meta({ id: 'AuditList' });
