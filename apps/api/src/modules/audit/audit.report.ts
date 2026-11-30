import { auditActionLabel, auditEntityLabel, can, type Actor } from '@escolinha/shared';
import { Readable } from 'node:stream';
import type { Db } from '../../db/client.js';
import { forbidden } from '../../http/errors.js';
import { CSV_BOM, csvRow } from './audit.csv.js';
import { listAuditRecords, type AuditFilter, type AuditRecord } from './audit.repository.js';
import {
  decodeCursor,
  encodeCursor,
  type AuditFilterQuery,
  type AuditListQuery,
} from './audit.schemas.js';

export type AuditChangeView =
  | { field: string; kind: 'changed'; before: unknown; after: unknown }
  | { field: string; kind: 'redacted' };

export interface AuditEntryView {
  id: number;
  createdAt: string;
  action: string;
  entity: string;
  entityId: string | null;
  actor: { userId: string; fullName: string } | null;
  ip: string | null;
  changes: AuditChangeView[];
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * The stored `changes` as a list. Only a plain `{ before, after }` pair exposes values: a
 * `{ redacted: true }` marker, and anything of an unexpected shape, becomes `redacted`, so a
 * malformed row can never leak a sensitive value.
 */
export function viewChanges(stored: unknown): AuditChangeView[] {
  if (!isRecord(stored)) return [];
  return Object.entries(stored).map(([field, value]): AuditChangeView => {
    if (isRecord(value) && value.redacted !== true && 'before' in value && 'after' in value) {
      return { field, kind: 'changed', before: value.before ?? null, after: value.after ?? null };
    }
    return { field, kind: 'redacted' };
  });
}

function toEntry(record: AuditRecord): AuditEntryView {
  return {
    id: record.id,
    createdAt: record.createdAt.toISOString(),
    action: record.action,
    entity: record.entity,
    entityId: record.entityId,
    actor:
      record.actorUserId && record.actorName
        ? { userId: record.actorUserId, fullName: record.actorName }
        : null,
    ip: record.ip,
    changes: viewChanges(record.changes),
  };
}

// Brasília has had no daylight saving time since 2019, so a fixed offset is exact.
const dayStart = (day: string) => new Date(`${day}T00:00:00-03:00`);
const DAY_MS = 24 * 60 * 60 * 1000;

function toFilter(query: AuditFilterQuery): AuditFilter {
  return {
    actorUserId: query.actor,
    entity: query.entity,
    action: query.action,
    from: query.from ? dayStart(query.from) : undefined,
    before: query.to ? new Date(dayStart(query.to).getTime() + DAY_MS) : undefined,
  };
}

/** One page of `filter`, newest first, with the cursor of the next (older) page. */
async function pageOf(
  db: Db,
  filter: AuditFilter,
  query: { limit: number; cursor?: string | undefined },
): Promise<{ entries: AuditEntryView[]; nextCursor: string | null }> {
  const afterId =
    query.cursor === undefined ? undefined : (decodeCursor(query.cursor) ?? undefined);
  const records = await listAuditRecords(db, filter, { limit: query.limit + 1, afterId });
  const page = records.slice(0, query.limit);
  const last = page[page.length - 1];
  return {
    entries: page.map(toEntry),
    nextCursor: records.length > query.limit && last ? encodeCursor(last.id) : null,
  };
}

/** `GET /audit-logs`: one page of entries, newest first. */
export async function listAuditLogs(db: Db, actor: Actor, query: AuditListQuery) {
  if (!can(actor, 'audit-logs.read')) throw forbidden();
  return pageOf(db, toFilter(query), query);
}

/**
 * One page of the entries about `subjects`, newest first: the history tab of a profile. The
 * caller checks permission first. Changes are viewed as in the report, so sensitive fields stay
 * names only.
 */
export function listSubjectHistory(
  db: Db,
  subjects: NonNullable<AuditFilter['subjects']>,
  query: { limit: number; cursor?: string | undefined },
): Promise<{ entries: AuditEntryView[]; nextCursor: string | null }> {
  return pageOf(db, { subjects }, query);
}

const clock = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

/** `dd/mm/aaaa hh:mm:ss` in Brasília time. */
function formatDateTime(date: Date): string {
  const part = Object.fromEntries(clock.formatToParts(date).map((p) => [p.type, p.value]));
  return `${part.day}/${part.month}/${part.year} ${part.hour}:${part.minute}:${part.second}`;
}

function formatValue(value: unknown): string {
  if (value === null || value === undefined) return '(vazio)';
  return typeof value === 'string' ? value : JSON.stringify(value);
}

function summarize(changes: AuditChangeView[]): string {
  return changes
    .map((change) =>
      change.kind === 'redacted'
        ? `${change.field}: (alterado)`
        : `${change.field}: ${formatValue(change.before)} → ${formatValue(change.after)}`,
    )
    .join(' | ');
}

export const CSV_HEADERS = [
  'Data e hora',
  'Autor',
  'Ação',
  'Entidade',
  'ID da entidade',
  'Alterações',
  'IP',
] as const;

const EXPORT_BATCH = 500;

async function* csvChunks(db: Db, filter: AuditFilter): AsyncGenerator<string> {
  yield CSV_BOM + csvRow(CSV_HEADERS);
  let afterId: number | undefined;
  for (;;) {
    const records = await listAuditRecords(db, filter, { limit: EXPORT_BATCH, afterId });
    if (records.length === 0) return;
    let chunk = '';
    for (const record of records) {
      const entry = toEntry(record);
      chunk += csvRow([
        formatDateTime(record.createdAt),
        entry.actor?.fullName ?? 'Sistema',
        auditActionLabel(entry.action),
        auditEntityLabel(entry.entity),
        entry.entityId,
        summarize(entry.changes),
        entry.ip,
      ]);
    }
    yield chunk;
    if (records.length < EXPORT_BATCH) return;
    afterId = records[records.length - 1]?.id;
  }
}

/** `GET /audit-logs/export`: the whole filtered report as a stream of CSV text. */
export function exportAuditLogs(db: Db, actor: Actor, query: AuditFilterQuery): Readable {
  if (!can(actor, 'audit-logs.export')) throw forbidden();
  return Readable.from(csvChunks(db, toFilter(query)));
}
