import type { AuditEntry } from '@escolinha/api-client';
import {
  auditActionLabel,
  auditEntityLabel,
  auditFieldLabel,
  auditValueLabel,
} from '@escolinha/shared';
import type { ReactNode } from 'react';
import { Dialog } from '@/components/ui/dialog';
import { formatDateTime } from '@/lib/format-date-time';

type Change = AuditEntry['changes'][number];

/** Actions that bring a record into existence or remove it (`x.create`, `group.member_remove`). */
const CREATION =
  /[._](create|add)$|\.(invite|upload|submit|link|grant|open|duplicate|convoke|copy)$/;
const REMOVAL = /[._](delete|remove)$|\.(revoke|unlink)$/;

const isEmpty = (value: unknown) => value === null || value === undefined;

/**
 * Which value columns an entry needs. A creation has no "Antes" and a removal no "Depois", but a
 * side is only dropped when it is empty in every row, so no stored value is ever hidden.
 */
function sidesOf(entry: AuditEntry): ('before' | 'after')[] {
  const empty = (side: 'before' | 'after') =>
    entry.changes.every((change) => change.kind === 'redacted' || isEmpty(change[side]));
  if (CREATION.test(entry.action) && empty('before')) return ['after'];
  if (REMOVAL.test(entry.action) && empty('after')) return ['before'];
  return ['before', 'after'];
}

const SIDE_LABELS = { before: 'Antes', after: 'Depois' };

/** A stored value as readable pt-BR text; lists and objects are spelled out, never raw JSON. */
function valueText(entity: string, field: string, value: unknown): string {
  if (isEmpty(value) || value === '') return 'vazio';
  const label = auditValueLabel(entity, field, value);
  if (label !== undefined) return label;
  if (typeof value === 'boolean') return value ? 'Sim' : 'Não';
  if (Array.isArray(value)) {
    if (value.length === 0) return 'vazio';
    const nested = value.some((item) => typeof item === 'object' && item !== null);
    return value.map((item) => valueText(entity, field, item)).join(nested ? '\n' : ', ');
  }
  if (typeof value === 'object') {
    const parts = Object.entries(value).map(
      ([key, item]) => `${auditFieldLabel(key, entity)}: ${valueText(entity, key, item)}`,
    );
    return parts.length > 0 ? parts.join('; ') : 'vazio';
  }
  // What is left of a JSON value: a string or a number.
  return typeof value === 'string' || typeof value === 'number' ? String(value) : 'vazio';
}

function Value({ entity, field, value }: { entity: string; field: string; value: unknown }) {
  const text = valueText(entity, field, value);
  // Long words and links break at any character, and line breaks of a comment are kept.
  return (
    <span
      className={
        text === 'vazio'
          ? 'italic text-muted-foreground'
          : 'whitespace-pre-wrap [overflow-wrap:anywhere]'
      }
    >
      {text}
    </span>
  );
}

const cellClass = 'border-b border-border py-2 pr-2 text-left align-top [overflow-wrap:anywhere]';

function ChangeTable({ entry }: { entry: AuditEntry }) {
  const sides = sidesOf(entry);
  const redacted = (change: Change) => change.kind === 'redacted';
  return (
    <table className="w-full table-fixed border-collapse text-sm">
      <caption className="sr-only">Campos alterados</caption>
      <thead>
        <tr className="text-xs text-muted-foreground">
          <th scope="col" className={`${cellClass} w-[30%] font-semibold`}>
            Campo
          </th>
          {sides.map((side) => (
            <th key={side} scope="col" className={`${cellClass} font-semibold`}>
              {SIDE_LABELS[side]}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {entry.changes.map((change) => (
          <tr key={change.field}>
            <th scope="row" className={`${cellClass} font-medium`}>
              {auditFieldLabel(change.field, entry.entity)}
            </th>
            {redacted(change) ? (
              <td colSpan={sides.length} className={`${cellClass} text-muted-foreground`}>
                Dado protegido
              </td>
            ) : (
              sides.map((side) => (
                <td key={side} className={cellClass}>
                  <Value
                    entity={entry.entity}
                    field={change.field}
                    value={change.kind === 'changed' ? change[side] : null}
                  />
                </td>
              ))
            )}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Detail({ term, children }: { term: string; children: ReactNode }) {
  return (
    <>
      <dt className="text-muted-foreground">{term}</dt>
      <dd className="min-w-0 [overflow-wrap:anywhere]">{children}</dd>
    </>
  );
}

/** One audit entry in full: who did what and when, and each field before and after. */
export function AuditEntryDialog({ entry, onClose }: { entry: AuditEntry; onClose: () => void }) {
  return (
    <Dialog title="Detalhes do registro" onClose={onClose} dismissible wide>
      <div className="flex flex-col gap-4">
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
          <Detail term="Ação">{auditActionLabel(entry.action)}</Detail>
          <Detail term="Data e hora">
            <time dateTime={entry.createdAt}>{formatDateTime(entry.createdAt)}</time>
          </Detail>
          <Detail term="Quem">{entry.actor?.fullName ?? 'Sistema'}</Detail>
          <Detail term="Registro">
            <span>{auditEntityLabel(entry.entity)}</span>
            {entry.entityId && (
              <span className="block text-xs text-muted-foreground">{entry.entityId}</span>
            )}
          </Detail>
        </dl>
        {entry.changes.length > 0 ? (
          <ChangeTable entry={entry} />
        ) : (
          <p className="text-sm">Este registro não tem alterações de campos.</p>
        )}
        <p className="text-xs text-muted-foreground [overflow-wrap:anywhere]">
          Registro nº {entry.id} · IP: {entry.ip ?? 'não registrado'}
        </p>
      </div>
    </Dialog>
  );
}
