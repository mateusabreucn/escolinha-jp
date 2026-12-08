import { client, type EventDetail } from '@escolinha/api-client';
import { googleCalendarUrl } from '@escolinha/shared';
import { CalendarPlus, Download, ExternalLink } from 'lucide-react';
import type { ReactNode } from 'react';
import { useCategories } from './event-queries';

export function Item({ label, children }: { label: string; children: ReactNode }) {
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

export function CategoryNames({ ids }: { ids: readonly string[] }) {
  const categories = useCategories();
  const names = (categories.data ?? [])
    .filter((category) => ids.includes(category.id))
    .map((category) => category.name);
  if (names.length === 0) return null;
  return <Item label="Categorias">{names.join(', ')}</Item>;
}

/** The links of an event, the authorization template and "Adicionar ao Google Agenda". */
export function EventLinks({ event }: { event: EventDetail }) {
  const google = googleCalendarUrl({
    ...event,
    url: `${window.location.origin}/eventos/${event.id}`,
  });
  const template = client.buildUrl({
    url: '/api/events/{id}/template',
    path: { id: event.id },
  });
  return (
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
  );
}
