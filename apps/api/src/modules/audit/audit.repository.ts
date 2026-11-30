import { and, desc, eq, gte, lt, or, sql, type SQL } from 'drizzle-orm';
import { auditLogs, people, users } from '../../db/schema/index.js';
import type { DbExecutor } from '../auth/auth.repository.js';

export interface AuditFilter {
  actorUserId?: string | undefined;
  entity?: string | undefined;
  action?: string | undefined;
  /** Inclusive lower bound. */
  from?: Date | undefined;
  /** Exclusive upper bound. */
  before?: Date | undefined;
  /** Entries about any of these entities (an athlete's history: the athlete and its person). */
  subjects?: readonly { entity: string; entityId: string }[] | undefined;
}

/** An `audit_logs` row with the actor's name; `changes` is exactly what is stored. */
export interface AuditRecord {
  id: number;
  createdAt: Date;
  action: string;
  entity: string;
  entityId: string | null;
  actorUserId: string | null;
  actorName: string | null;
  ip: string | null;
  changes: unknown;
}

/**
 * Newest first (by id, which grows with time), at most `limit` rows with an id below `afterId`.
 * Keyset paging: stable while new rows arrive, unlike an offset.
 */
export async function listAuditRecords(
  db: DbExecutor,
  filter: AuditFilter,
  page: { limit: number; afterId?: number | undefined },
): Promise<AuditRecord[]> {
  const conditions: SQL[] = [];
  if (filter.actorUserId) conditions.push(eq(auditLogs.actorUserId, filter.actorUserId));
  if (filter.entity) conditions.push(eq(auditLogs.entity, filter.entity));
  if (filter.action) conditions.push(eq(auditLogs.action, filter.action));
  if (filter.from) conditions.push(gte(auditLogs.createdAt, filter.from));
  if (filter.before) conditions.push(lt(auditLogs.createdAt, filter.before));
  if (filter.subjects) {
    const subject = or(
      ...filter.subjects.map(({ entity, entityId }) =>
        and(eq(auditLogs.entity, entity), eq(auditLogs.entityId, entityId)),
      ),
    );
    // No subject matches nothing, never everything.
    conditions.push(subject ?? sql`false`);
  }
  if (page.afterId !== undefined) conditions.push(lt(auditLogs.id, page.afterId));

  return db
    .select({
      id: auditLogs.id,
      createdAt: auditLogs.createdAt,
      action: auditLogs.action,
      entity: auditLogs.entity,
      entityId: auditLogs.entityId,
      actorUserId: auditLogs.actorUserId,
      actorName: people.fullName,
      ip: auditLogs.ip,
      changes: auditLogs.changes,
    })
    .from(auditLogs)
    .leftJoin(users, eq(users.id, auditLogs.actorUserId))
    .leftJoin(people, eq(people.id, users.personId))
    .where(and(...conditions))
    .orderBy(desc(auditLogs.id))
    .limit(page.limit);
}
