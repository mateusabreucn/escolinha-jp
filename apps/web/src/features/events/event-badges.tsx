import type { EventListItem } from '@escolinha/api-client';
import { eventAccessLabels, eventTypeLabels } from '@escolinha/shared';
import { Badge } from '@/features/groups/ui-parts';
import { CANCELLED } from './labels';

/** The type, "Aberto" or "Exclusivo" and, when it was, "Cancelado". */
export function EventBadges({
  event,
}: {
  event: Pick<EventListItem, 'type' | 'access' | 'cancelledAt'>;
}) {
  return (
    <p className="flex flex-wrap gap-2">
      <Badge>{eventTypeLabels[event.type]}</Badge>
      <Badge>{eventAccessLabels[event.access]}</Badge>
      {event.cancelledAt !== null && <Badge tone="danger">{CANCELLED}</Badge>}
    </p>
  );
}
