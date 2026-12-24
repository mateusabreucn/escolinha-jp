import { can } from '@escolinha/shared';
import type { ReactNode } from 'react';
import { Page } from '@/components/ui/page';
import { useCurrentActor } from '@/features/auth/use-current-actor';
import { LoadingNote } from '@/features/groups/ui-parts';
import { EventForm } from './event-form';
import { BACK_TO_EVENTS, LoadEvent } from './event-load';
import { CANCELLED_NOT_EDITABLE, NO_ACCESS } from './labels';

/** The title and the gate of the two form screens: management and admin only. */
function ManagementScreen({ title, children }: { title: string; children: ReactNode }) {
  const { actor, status } = useCurrentActor();
  return (
    <Page title={title} back={BACK_TO_EVENTS} width="form">
      {status === 'loading' ? (
        <LoadingNote />
      ) : can(actor, 'events.manage') ? (
        children
      ) : (
        <p>{NO_ACCESS}</p>
      )}
    </Page>
  );
}

export function NewEventPage() {
  return (
    <ManagementScreen title="Novo evento">
      <EventForm />
    </ManagementScreen>
  );
}

export function EditEventPage() {
  return (
    <ManagementScreen title="Editar evento">
      <LoadEvent>
        {(event) => {
          if (event.view !== 'full') return <p>{NO_ACCESS}</p>;
          if (!event.canEdit) {
            return <p>{CANCELLED_NOT_EDITABLE}</p>;
          }
          return <EventForm key={event.id} event={event} />;
        }}
      </LoadEvent>
    </ManagementScreen>
  );
}
