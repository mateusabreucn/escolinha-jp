import { client, type EventDetail } from '@escolinha/api-client';
import { competitionLevelLabels, eventPlace, googleCalendarUrl } from '@escolinha/shared';
import { CalendarPlus, Download, ExternalLink } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import { CancelEventDialog, DeleteEventDialog } from './event-dialogs';
import { useCategories } from './event-queries';
import { eventPeriod } from './event-time';
import { participantsLabel } from './labels';

/** The event as management and coaches get it (the family view belongs to "Minha área"). */
export type StaffEvent = Exclude<EventDetail, { view: 'family' }>;

function Item({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="[overflow-wrap:anywhere]">{children}</dd>
    </div>
  );
}

function NewTabLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex min-h-11 items-center gap-2 self-start text-sm font-medium text-primary underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
    >
      {children}
      <span className="sr-only">(abre em uma nova aba)</span>
    </a>
  );
}

function CategoryNames({ ids }: { ids: readonly string[] }) {
  const categories = useCategories();
  const names = (categories.data ?? [])
    .filter((category) => ids.includes(category.id))
    .map((category) => category.name);
  if (names.length === 0) return null;
  return <Item label="Categorias">{names.join(', ')}</Item>;
}

const yesNo = (value: boolean) => (value ? 'Sim' : 'Não');

/** The "Detalhes" tab: the data, the links and, as the server allows, edit, cancel and delete. */
export function EventDetails({ event }: { event: StaffEvent }) {
  const [dialog, setDialog] = useState<'cancel' | 'delete' | null>(null);
  const place = eventPlace(event);
  const google = googleCalendarUrl({
    ...event,
    url: `${window.location.origin}/eventos/${event.id}`,
  });
  const template = client.buildUrl({
    url: '/api/events/{id}/template',
    path: { id: event.id },
  });

  return (
    <div className="flex flex-col gap-4">
      {event.cancelledAt !== null && event.cancelReason && (
        <dl className="rounded-lg border border-danger p-3">
          <Item label="Motivo do cancelamento">{event.cancelReason}</Item>
        </dl>
      )}
      <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Item label="Quando">{eventPeriod(event.startsAt, event.endsAt)}</Item>
        {place && <Item label="Onde">{place}</Item>}
        {event.type === 'external_competition' && (
          <>
            {event.level && <Item label="Nível">{competitionLevelLabels[event.level]}</Item>}
            {event.organizerName && <Item label="Organizador">{event.organizerName}</Item>}
            {event.categoryIds.length > 0 && <CategoryNames ids={event.categoryIds} />}
          </>
        )}
        <Item label="Inscritos e convocados">{participantsLabel(event.participantCount)}</Item>
        <Item label="Conta na frequência">{yesNo(event.countsForAttendance)}</Item>
        <Item label="Exige autorização de viagem">{yesNo(event.requiresTravelAuthorization)}</Item>
        {event.access === 'open' && (
          <Item label="Mostrar no site">{yesNo(event.showOnWebsite)}</Item>
        )}
      </dl>
      {event.description && (
        <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{event.description}</p>
      )}

      <div className="flex flex-col">
        {event.infoUrl && (
          <NewTabLink href={event.infoUrl}>
            <ExternalLink aria-hidden className="size-4" />
            Informações do evento
          </NewTabLink>
        )}
        {event.resultsUrl && (
          <NewTabLink href={event.resultsUrl}>
            <ExternalLink aria-hidden className="size-4" />
            Resultados publicados
          </NewTabLink>
        )}
        {event.requiresTravelAuthorization &&
          (event.templateAvailable ? (
            <NewTabLink href={template}>
              <Download aria-hidden className="size-4" />
              Baixar modelo de autorização
            </NewTabLink>
          ) : (
            <p className="text-sm text-muted-foreground">Modelo não disponível</p>
          ))}
        <NewTabLink href={google}>
          <CalendarPlus aria-hidden className="size-4" />
          Adicionar ao Google Agenda
        </NewTabLink>
      </div>

      {event.view === 'full' && (event.canEdit || event.canCancel || event.canDelete) && (
        <div className="flex flex-col gap-2 border-t border-border pt-4 sm:flex-row">
          {event.canEdit && (
            <Button asChild>
              <Link to={`/eventos/${event.id}/editar`}>Editar evento</Link>
            </Button>
          )}
          {event.canCancel && (
            <Button type="button" variant="outline" onClick={() => setDialog('cancel')}>
              Cancelar evento
            </Button>
          )}
          {event.canDelete && (
            <Button
              type="button"
              variant="outline"
              className="text-danger"
              onClick={() => setDialog('delete')}
            >
              Excluir evento
            </Button>
          )}
        </div>
      )}
      {event.view === 'full' && dialog === 'cancel' && (
        <CancelEventDialog event={event} onClose={() => setDialog(null)} />
      )}
      {event.view === 'full' && dialog === 'delete' && (
        <DeleteEventDialog event={event} onClose={() => setDialog(null)} />
      )}
    </div>
  );
}
