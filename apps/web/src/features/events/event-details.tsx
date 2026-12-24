import type { EventDetail } from '@escolinha/api-client';
import { competitionLevelLabels, eventPlace } from '@escolinha/shared';
import { useState } from 'react';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import { PageActions } from '@/components/ui/page';
import { CancelEventDialog, DeleteEventDialog } from './event-dialogs';
import { CategoryNames, EventLinks, Item } from './event-info';
import { eventPeriod } from './event-time';
import { participantsLabel } from './labels';

/** The event as management and coaches get it. */
export type StaffEvent = Exclude<EventDetail, { view: 'family' }>;

const yesNo = (value: boolean) => (value ? 'Sim' : 'Não');

/** The "Detalhes" tab: the data, the links and, as the server allows, edit, cancel and delete. */
export function EventDetails({ event }: { event: StaffEvent }) {
  const [dialog, setDialog] = useState<'cancel' | 'delete' | null>(null);
  const place = eventPlace(event);

  return (
    <div className="flex flex-col gap-4">
      {event.view === 'full' && event.canEdit && (
        <PageActions>
          <Button asChild>
            <Link to={`/eventos/${event.id}/editar`}>Editar evento</Link>
          </Button>
        </PageActions>
      )}
      {event.cancelledAt !== null && event.cancelReason && (
        <dl className="rounded-lg border border-danger p-3">
          <Item label="Motivo do cancelamento">{event.cancelReason}</Item>
        </dl>
      )}
      <dl className="grid grid-cols-1 gap-x-8 gap-y-3 sm:grid-cols-2 xl:grid-cols-3">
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
        <p className="max-w-3xl whitespace-pre-wrap [overflow-wrap:anywhere]">
          {event.description}
        </p>
      )}

      <EventLinks event={event} />

      {event.view === 'full' && (event.canCancel || event.canDelete) && (
        <div className="flex flex-col gap-2 border-t border-border pt-4 sm:flex-row">
          {event.canCancel && (
            <Button type="button" variant="secondary" onClick={() => setDialog('cancel')}>
              Cancelar evento
            </Button>
          )}
          {event.canDelete && (
            <Button
              type="button"
              variant="secondary"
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
