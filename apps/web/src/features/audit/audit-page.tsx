import { getApiAuditLogsInfiniteOptions, type AuditEntry } from '@escolinha/api-client';
import {
  AUDIT_ACTIONS,
  AUDIT_ENTITIES,
  auditActionLabel,
  auditEntityLabel,
  auditFieldLabel,
  auditValueLabel,
  can,
} from '@escolinha/shared';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Download, ScrollText } from 'lucide-react';
import { useState } from 'react';
import { DateField } from '@/components/ui/date-field';
import { Button } from '@/components/ui/button';
import { DataList, type DataColumn } from '@/components/ui/data-list';
import { ListEmptyState } from '@/components/ui/empty-state';
import { FilterBar, FilterField } from '@/components/ui/filter-bar';
import { PageHeader } from '@/components/ui/page-header';
import { Select } from '@/components/ui/select';
import { readApiError } from '@/features/auth/api-error';
import { useCurrentActor } from '@/features/auth/use-current-actor';
import { formatDateTime } from '@/lib/format-date-time';
import { AuthorFilter } from './author-filter';

const NO_ACCESS = 'Você não tem permissão para ver esta página.';

interface Filters {
  actor: string;
  entity: string;
  action: string;
  from: string;
  to: string;
}

const NO_FILTERS: Filters = { actor: '', entity: '', action: '', from: '', to: '' };

/** The filters that are set, as the query both the list and the CSV link send. */
function filterParams(filters: Filters): Record<string, string> {
  return Object.fromEntries(Object.entries(filters).filter(([, value]) => value !== ''));
}

function FilterForm({
  filters,
  onChange,
  hideClear,
}: {
  filters: Filters;
  onChange: (next: Filters) => void;
  hideClear: boolean;
}) {
  const set = (key: keyof Filters) => (event: { target: { value: string } }) =>
    onChange({ ...filters, [key]: event.target.value });

  return (
    <FilterBar
      activeCount={Object.values(filters).filter((value) => value !== '').length}
      hideClear={hideClear}
      onClear={() => onChange(NO_FILTERS)}
    >
      <FilterField label="Autor" id="audit-actor">
        <AuthorFilter
          id="audit-actor"
          value={filters.actor}
          onChange={(actor) => onChange({ ...filters, actor })}
        />
      </FilterField>
      <FilterField label="Ação" id="audit-action">
        <Select id="audit-action" value={filters.action} onChange={set('action')}>
          <option value="">Todas</option>
          {AUDIT_ACTIONS.map((action) => (
            <option key={action} value={action}>
              {auditActionLabel(action)}
            </option>
          ))}
        </Select>
      </FilterField>
      <FilterField label="Entidade" id="audit-entity">
        <Select id="audit-entity" value={filters.entity} onChange={set('entity')}>
          <option value="">Todas</option>
          {AUDIT_ENTITIES.map((entity) => (
            <option key={entity} value={entity}>
              {auditEntityLabel(entity)}
            </option>
          ))}
        </Select>
      </FilterField>
      <FilterField label="De" id="audit-from">
        <DateField
          id="audit-from"
          max={filters.to || undefined}
          value={filters.from}
          onChange={set('from')}
        />
      </FilterField>
      <FilterField label="Até" id="audit-to">
        <DateField
          id="audit-to"
          min={filters.from || undefined}
          value={filters.to}
          onChange={set('to')}
        />
      </FilterField>
    </FilterBar>
  );
}

function Value({ entity, field, value }: { entity: string; field: string; value: unknown }) {
  if (value === null || value === undefined) {
    return <span className="italic text-muted-foreground">vazio</span>;
  }
  const label = auditValueLabel(entity, field, value);
  if (label !== undefined) return <span>{label}</span>;
  if (typeof value === 'boolean') return <span>{value ? 'Sim' : 'Não'}</span>;
  // Long words and links break at any character, and line breaks of a comment are kept.
  return (
    <span className="whitespace-pre-wrap [overflow-wrap:anywhere]">
      {typeof value === 'string' ? value : JSON.stringify(value)}
    </span>
  );
}

function ChangeRow({ entity, change }: { entity: string; change: AuditEntry['changes'][number] }) {
  const label = auditFieldLabel(change.field, entity);
  return (
    <div className="rounded-md bg-muted/50 p-2 text-sm">
      <p className="font-medium break-words">{label}</p>
      {change.kind === 'redacted' ? (
        <p className="text-muted-foreground">(alterado)</p>
      ) : (
        <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
          <dt className="text-muted-foreground">Antes</dt>
          <dd className="min-w-0">
            <Value entity={entity} field={change.field} value={change.before} />
          </dd>
          <dt className="text-muted-foreground">Depois</dt>
          <dd className="min-w-0">
            <Value entity={entity} field={change.field} value={change.after} />
          </dd>
        </dl>
      )}
    </div>
  );
}

const entryColumns: DataColumn<AuditEntry>[] = [
  {
    key: 'action',
    label: 'Ação',
    width: '1.2fr',
    render: (entry) => auditActionLabel(entry.action),
  },
  {
    key: 'when',
    label: 'Quando',
    width: '8.5rem',
    slot: 'subtitle',
    render: (entry) => <time dateTime={entry.createdAt}>{formatDateTime(entry.createdAt)}</time>,
  },
  {
    key: 'actor',
    label: 'Por',
    width: '1fr',
    labelOnCard: true,
    title: (entry) => entry.actor?.fullName ?? 'Sistema',
    render: (entry) => entry.actor?.fullName ?? 'Sistema',
  },
  {
    key: 'entity',
    label: 'Entidade',
    width: '1.2fr',
    render: (entry) => (
      <span className="break-all">
        {auditEntityLabel(entry.entity)}
        {entry.entityId && <span className="ml-2 text-xs">{entry.entityId}</span>}
      </span>
    ),
  },
  {
    key: 'changes',
    label: 'Alterações',
    width: '2fr',
    render: (entry) =>
      entry.changes.length > 0 ? (
        <span className="flex flex-col gap-2">
          {entry.changes.map((change) => (
            <ChangeRow key={change.field} entity={entry.entity} change={change} />
          ))}
        </span>
      ) : (
        '—'
      ),
  },
];

function AuditReport() {
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const invalidRange = filters.from !== '' && filters.to !== '' && filters.from > filters.to;
  const params = filterParams(filters);

  const report = useInfiniteQuery({
    ...getApiAuditLogsInfiniteOptions({ query: params }),
    initialPageParam: {},
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    enabled: !invalidRange,
    retry: false,
  });

  const search = new URLSearchParams(params).toString();
  const csvHref = `/api/audit-logs/export${search ? `?${search}` : ''}`;
  const entries = report.data?.pages.flatMap((page) => page.entries) ?? [];
  const filtering = Object.values(filters).some((value) => value !== '');

  let body;
  if (report.isError) {
    body =
      readApiError(report.error)?.code === 'forbidden' ? (
        <p>{NO_ACCESS}</p>
      ) : (
        <div role="alert" className="flex flex-col items-start gap-3">
          <p>Não foi possível carregar a auditoria.</p>
          <Button variant="secondary" onClick={() => void report.refetch()}>
            Tentar novamente
          </Button>
        </div>
      );
  } else if (report.isPending && !invalidRange) {
    body = (
      <p role="status" className="text-sm text-muted-foreground">
        Carregando…
      </p>
    );
  } else if (entries.length === 0) {
    body = !invalidRange && (
      <ListEmptyState
        icon={ScrollText}
        title="Nenhum registro de auditoria ainda."
        description="As ações feitas no painel aparecem aqui."
        hasActiveFilters={filtering}
        onClearFilters={() => setFilters(NO_FILTERS)}
      />
    );
  } else {
    body = (
      <>
        <DataList
          label="Registros de auditoria"
          columns={entryColumns}
          items={entries}
          getKey={(entry) => String(entry.id)}
          getLabel={(entry) =>
            `${auditActionLabel(entry.action)}, ${formatDateTime(entry.createdAt)}`
          }
        />
        {report.hasNextPage && (
          <Button
            variant="secondary"
            className="self-center"
            disabled={report.isFetchingNextPage}
            onClick={() => void report.fetchNextPage()}
          >
            {report.isFetchingNextPage ? 'Carregando…' : 'Carregar mais'}
          </Button>
        )}
      </>
    );
  }

  return (
    <>
      <PageHeader
        title="Auditoria"
        actions={
          invalidRange ? (
            <Button
              asChild
              variant="secondary"
              className="cursor-not-allowed text-muted-foreground hover:bg-background"
            >
              <a role="link" aria-disabled="true">
                <Download aria-hidden="true" className="size-4" />
                Baixar CSV
              </a>
            </Button>
          ) : (
            <Button asChild variant="secondary">
              <a href={csvHref} download>
                <Download aria-hidden="true" className="size-4" />
                Baixar CSV
              </a>
            </Button>
          )
        }
      />
      <FilterForm
        filters={filters}
        onChange={setFilters}
        hideClear={
          filtering && entries.length === 0 && !invalidRange && !report.isPending && !report.isError
        }
      />
      {invalidRange && (
        <p role="alert" className="text-sm font-medium text-danger">
          A data inicial deve ser anterior à data final.
        </p>
      )}
      {body}
    </>
  );
}

export function AuditPage() {
  const { actor, status } = useCurrentActor();
  const allowed = actor !== null && can(actor, 'audit-logs.read');

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-4">
      {status === 'loading' ? (
        <>
          <PageHeader title="Auditoria" />
          <p role="status" className="text-sm text-muted-foreground">
            Carregando…
          </p>
        </>
      ) : allowed ? (
        <AuditReport />
      ) : (
        <>
          <PageHeader title="Auditoria" />
          <p>{NO_ACCESS}</p>
        </>
      )}
    </div>
  );
}
