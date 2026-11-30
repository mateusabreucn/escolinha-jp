import { isDeepStrictEqual } from 'node:util';
import type { Db } from '../../db/client.js';
import { auditLogs } from '../../db/schema/index.js';

/** What a service can pass as `tx`: the database or a transaction opened with `db.transaction`. */
export type AuditExecutor = Pick<Db, 'insert'>;

/** Structural subset of `Actor` from `@escolinha/shared`; `null` for system actions (the seed). */
export type AuditActor = { userId: string } | null;

export type FieldChange = { before: unknown; after: unknown };
/** A sensitive field is recorded by name only: the marker carries no value. */
export type RedactedChange = { redacted: true };
export type AuditChanges = Record<string, FieldChange | RedactedChange>;

export interface RecordAuditInput {
  actor: AuditActor;
  /** For example `user.update`, `role.grant`. */
  action: string;
  entity: string;
  entityId: string | null;
  before?: Record<string, unknown> | undefined;
  after?: Record<string, unknown> | undefined;
  ip: string | null;
  /** Fields (health, socioeconomic) whose values must never reach the log. */
  sensitiveFields?: readonly string[] | undefined;
  /**
   * Fields recorded even when unchanged, because they say which row changed when `entityId`
   * alone does not (a guardian link is keyed by the athlete: `guardianPersonId`).
   */
  keyFields?: readonly string[] | undefined;
}

/**
 * Diff of two snapshots: only fields that changed, as before/after pairs, plus `keyFields` even
 * when unchanged. A missing side counts as `null`. Sensitive fields that changed appear as
 * `{ redacted: true }`, with no value.
 */
export function diffChanges(
  before: Record<string, unknown> | undefined,
  after: Record<string, unknown> | undefined,
  sensitiveFields: readonly string[] = [],
  keyFields: readonly string[] = [],
): AuditChanges {
  const sensitive = new Set(sensitiveFields);
  const keys = new Set(keyFields);
  const previous = before ?? {};
  const next = after ?? {};
  const changes: AuditChanges = {};
  for (const field of new Set([...Object.keys(previous), ...Object.keys(next)])) {
    const was = previous[field] ?? null;
    const now = next[field] ?? null;
    if (isDeepStrictEqual(was, now) && !keys.has(field)) continue;
    changes[field] = sensitive.has(field) ? { redacted: true } : { before: was, after: now };
  }
  return changes;
}

/**
 * Writes one append-only `audit_logs` row. Pass the transaction that makes the change, so a
 * rollback removes the row too.
 */
export async function recordAudit(tx: AuditExecutor, input: RecordAuditInput): Promise<void> {
  await tx.insert(auditLogs).values({
    actorUserId: input.actor?.userId ?? null,
    action: input.action,
    entity: input.entity,
    entityId: input.entityId,
    changes: diffChanges(input.before, input.after, input.sensitiveFields, input.keyFields),
    ip: input.ip,
  });
}
