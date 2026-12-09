import {
  getApiAuditLogsInfiniteOptions,
  getApiUsersOptions,
  type AuditEntry,
} from '@escolinha/api-client';
import {
  AUDIT_ACTIONS,
  AUDIT_ENTITIES,
  auditActionLabel,
  auditEntityLabel,
  can,
} from '@escolinha/shared';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { Download } from 'lucide-react';
import { useState, type ComponentProps } from 'react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { readApiError } from '@/features/auth/api-error';
import { useCurrentActor } from '@/features/auth/use-current-actor';
import { formatDateTime } from '@/lib/format-date-time';
import { cn } from '@/lib/utils';

const NO_ACCESS = 'Você não tem permissão para ver esta página.';

/**
 * pt-BR names for audited fields; anything else shows as stored. A name is shared by every entity
 * that records the field (`title` is also a training's), so each label has to be right for all.
 */
const FIELD_LABELS: Record<string, string> = {
  fullName: 'Nome',
  email: 'E-mail de login',
  role: 'Papel',
  status: 'Situação',
  // M5 comment edit (DEV-172): the text of a training comment.
  body: 'Texto',
  // M7 events.
  title: 'Título',
  type: 'Tipo',
  access: 'Acesso',
  startsAt: 'Início',
  endsAt: 'Término',
  location: 'Local',
  city: 'Cidade',
  state: 'UF',
  level: 'Nível',
  organizerName: 'Organizador',
  description: 'Descrição',
  infoUrl: 'Link de informações',
  resultsUrl: 'Link de resultados',
  showOnWebsite: 'Mostrar no site',
  countsForAttendance: 'Conta na frequência',
  requiresTravelAuthorization: 'Exige autorização de viagem',
  authorizationTemplateFileId: 'Modelo de autorização de viagem',
  cancelledAt: 'Cancelado em',
  cancelReason: 'Motivo do cancelamento',
  categoryIds: 'Categorias',
  // M7 competition settings.
  cbatClubCode: 'Código do clube na CBAt',
  cbatClubAcronym: 'Sigla do clube na CBAt',
  travelAuthorizationTemplateFileId: 'Modelo padrão de autorização de viagem',
  // M7 athlete CBAt data.
  cbatNumber: 'Nº de registro CBAt',
  cbatInscriptionValidUntil: 'Inscrição CBAt válida até',
  susCardNumber: 'Cartão SUS',
  // M7 participations, convocations and travel authorizations.
  rsvp: 'Resposta de presença',
  origin: 'Origem',
  eventId: 'Evento',
  athleteId: 'Atleta',
  participationId: 'Participação',
  groupIds: 'Grupos',
  athleteIds: 'Atletas',
  addedCount: 'Atletas adicionados',
  skippedCount: 'Atletas ignorados',
  version: 'Versão',
  reviewNote: 'Observação da análise',
  fileId: 'Arquivo',
  // M7 competition results.
  disciplineId: 'Prova',
  categoryId: 'Categoria',
  phase: 'Fase',
  heatNumber: 'Bateria',
  lane: 'Raia',
  bib: 'Número de peito',
  position: 'Colocação',
  mark: 'Marca',
  markValue: 'Valor da marca',
  timing: 'Cronometragem',
  wind: 'Vento',
  dqRule: 'Regra da desclassificação',
  qualification: 'Classificação',
  points: 'Pontos',
  attempts: 'Tentativas',
  notes: 'Observações',
  enteredAs: 'Lançado por',
  // M7 personal marks, training mark reviews and the item discipline link.
  date: 'Data',
  context: 'Contexto',
  competitionName: 'Nome da competição',
  itemId: 'Item do treino',
  setNumber: 'Série',
  action: 'Ação',
  originalValue: 'Valor original',
  correctedMark: 'Marca corrigida',
  correctedValue: 'Valor corrigido',
  reason: 'Motivo',
};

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

function Select({ className, ...props }: ComponentProps<'select'>) {
  return (
    <select
      className={cn(
        'min-h-11 w-full rounded-md border border-border bg-background px-3 text-base focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary',
        className,
      )}
      {...props}
    />
  );
}

function Field({ label, id, children }: { label: string; id: string; children: React.ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <Label htmlFor={id}>{label}</Label>
      {children}
    </div>
  );
}

function FilterForm({
  filters,
  onChange,
  invalidRange,
}: {
  filters: Filters;
  onChange: (next: Filters) => void;
  invalidRange: boolean;
}) {
  const users = useQuery({ ...getApiUsersOptions({ query: { pageSize: 100 } }), retry: false });
  const set = (key: keyof Filters) => (event: { target: { value: string } }) =>
    onChange({ ...filters, [key]: event.target.value });

  return (
    <form
      aria-label="Filtros"
      className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5"
      onSubmit={(event) => event.preventDefault()}
    >
      <Field label="Autor" id="audit-actor">
        <Select id="audit-actor" value={filters.actor} onChange={set('actor')}>
          <option value="">Todos</option>
          {users.data?.users.map((user) => (
            <option key={user.id} value={user.id}>
              {user.fullName}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Ação" id="audit-action">
        <Select id="audit-action" value={filters.action} onChange={set('action')}>
          <option value="">Todas</option>
          {AUDIT_ACTIONS.map((action) => (
            <option key={action} value={action}>
              {auditActionLabel(action)}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Entidade" id="audit-entity">
        <Select id="audit-entity" value={filters.entity} onChange={set('entity')}>
          <option value="">Todas</option>
          {AUDIT_ENTITIES.map((entity) => (
            <option key={entity} value={entity}>
              {auditEntityLabel(entity)}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="De" id="audit-from">
        <input
          id="audit-from"
          type="date"
          max={filters.to || undefined}
          value={filters.from}
          onChange={set('from')}
          className="min-h-11 w-full rounded-md border border-border bg-background px-3 text-base focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        />
      </Field>
      <Field label="Até" id="audit-to">
        <input
          id="audit-to"
          type="date"
          min={filters.from || undefined}
          value={filters.to}
          onChange={set('to')}
          className="min-h-11 w-full rounded-md border border-border bg-background px-3 text-base focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        />
      </Field>
      {invalidRange && (
        <p role="alert" className="text-sm font-medium text-danger sm:col-span-2 lg:col-span-5">
          A data inicial deve ser anterior à data final.
        </p>
      )}
    </form>
  );
}

function Value({ value }: { value: unknown }) {
  if (value === null || value === undefined) {
    return <span className="italic text-muted-foreground">vazio</span>;
  }
  // Long words and links break at any character, and line breaks of a comment are kept.
  return (
    <span className="whitespace-pre-wrap [overflow-wrap:anywhere]">
      {typeof value === 'string' ? value : JSON.stringify(value)}
    </span>
  );
}

function ChangeRow({ change }: { change: AuditEntry['changes'][number] }) {
  const label = FIELD_LABELS[change.field] ?? change.field;
  return (
    <div className="rounded-md bg-muted/50 p-2 text-sm">
      <p className="font-medium break-words">{label}</p>
      {change.kind === 'redacted' ? (
        <p className="text-muted-foreground">(alterado)</p>
      ) : (
        <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
          <dt className="text-muted-foreground">Antes</dt>
          <dd className="min-w-0">
            <Value value={change.before} />
          </dd>
          <dt className="text-muted-foreground">Depois</dt>
          <dd className="min-w-0">
            <Value value={change.after} />
          </dd>
        </dl>
      )}
    </div>
  );
}

function EntryItem({ entry }: { entry: AuditEntry }) {
  const when = formatDateTime(entry.createdAt);
  const action = auditActionLabel(entry.action);
  return (
    <li aria-label={`${action}, ${when}`}>
      <Card className="flex flex-col gap-2">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3">
          <p className="font-semibold">{action}</p>
          <time dateTime={entry.createdAt} className="text-sm text-muted-foreground">
            {when}
          </time>
        </div>
        <p className="text-sm">
          <span className="text-muted-foreground">Por </span>
          <span className="font-medium">{entry.actor?.fullName ?? 'Sistema'}</span>
        </p>
        <p className="text-sm text-muted-foreground break-all">
          <span>{auditEntityLabel(entry.entity)}</span>
          {entry.entityId && <span className="ml-2 text-xs">{entry.entityId}</span>}
        </p>
        {entry.changes.length > 0 && (
          <div className="flex flex-col gap-2">
            {entry.changes.map((change) => (
              <ChangeRow key={change.field} change={change} />
            ))}
          </div>
        )}
      </Card>
    </li>
  );
}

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

  let body;
  if (report.isError) {
    body =
      readApiError(report.error)?.code === 'forbidden' ? (
        <p>{NO_ACCESS}</p>
      ) : (
        <div role="alert" className="flex flex-col items-start gap-3">
          <p>Não foi possível carregar a auditoria.</p>
          <Button variant="outline" onClick={() => void report.refetch()}>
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
    body = !invalidRange && <p className="text-muted-foreground">Nenhum registro encontrado.</p>;
  } else {
    body = (
      <>
        <ul className="flex flex-col gap-3">
          {entries.map((entry) => (
            <EntryItem key={entry.id} entry={entry} />
          ))}
        </ul>
        {report.hasNextPage && (
          <Button
            variant="outline"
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
      <FilterForm filters={filters} onChange={setFilters} invalidRange={invalidRange} />
      <div>
        {invalidRange ? (
          <Button
            asChild
            variant="outline"
            className="w-full cursor-not-allowed text-muted-foreground hover:bg-background sm:w-auto"
          >
            <a role="link" aria-disabled="true">
              <Download aria-hidden="true" className="size-4" />
              Baixar CSV
            </a>
          </Button>
        ) : (
          <Button asChild variant="outline" className="w-full sm:w-auto">
            <a href={csvHref} download>
              <Download aria-hidden="true" className="size-4" />
              Baixar CSV
            </a>
          </Button>
        )}
      </div>
      {body}
    </>
  );
}

export function AuditPage() {
  const { actor, status } = useCurrentActor();
  const allowed = actor !== null && can(actor, 'audit-logs.read');

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-4">
      <h1 className="text-2xl font-semibold">Auditoria</h1>
      {status === 'loading' ? (
        <p role="status" className="text-sm text-muted-foreground">
          Carregando…
        </p>
      ) : allowed ? (
        <AuditReport />
      ) : (
        <p>{NO_ACCESS}</p>
      )}
    </div>
  );
}
