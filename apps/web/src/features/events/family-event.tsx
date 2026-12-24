import type { EventFamilyView } from '@escolinha/api-client';
import { competitionLevelLabels, eventPlace } from '@escolinha/shared';
import { Page, PageColumns } from '@/components/ui/page';
import { EventBadges } from './event-badges';
import { CategoryNames, EventLinks, Item } from './event-info';
import { eventPeriod } from './event-time';
import { FamilyAthletes } from './family-athletes';
import { useBackToAgenda } from './family-links';

/** The event as a family gets it (M7-D14): what it is, and the answer of their athletes. */
export function FamilyEvent({ event }: { event: EventFamilyView }) {
  const place = eventPlace(event);
  const back = useBackToAgenda(event.athletes.map((athlete) => athlete.athleteId));
  return (
    <Page title={event.title} back={back} description={<EventBadges event={event} />}>
      {event.cancelledAt !== null && event.cancelReason && (
        <dl className="rounded-lg border border-danger p-3">
          <Item label="Motivo do cancelamento">{event.cancelReason}</Item>
        </dl>
      )}
      <PageColumns>
        <div className="flex min-w-0 flex-col gap-4">
          <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Item label="Quando">{eventPeriod(event.startsAt, event.endsAt)}</Item>
            {place && <Item label="Onde">{place}</Item>}
            {event.level && <Item label="Nível">{competitionLevelLabels[event.level]}</Item>}
            {event.organizerName && <Item label="Organizador">{event.organizerName}</Item>}
            {event.categoryIds.length > 0 && <CategoryNames ids={event.categoryIds} />}
          </dl>
          {event.description && (
            <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{event.description}</p>
          )}
          <EventLinks event={event} />
        </div>
        <FamilyAthletes event={event} withResults />
      </PageColumns>
    </Page>
  );
}
