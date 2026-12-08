import { can } from '@escolinha/shared';
import type { ReactNode } from 'react';
import { useCurrentActor } from '@/features/auth/use-current-actor';
import { LoadingNote } from '@/features/groups/ui-parts';
import { EventForm } from './event-form';
import { BackToEvents, LoadEvent } from './event-load';
import { CANCELLED_NOT_EDITABLE, NO_ACCESS } from './labels';

/** The title and the gate of the two form screens: management and admin only. */
function ManagementScreen({ title, children }: { title: string; children: ReactNode }) {
  const { actor, status } = useCurrentActor();
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-4">
      <h1 className="text-2xl font-semibold">{title}</h1>
      {status === 'loading' ? (
        <LoadingNote />
      ) : can(actor, 'events.manage') ? (
        children
      ) : (
        <p>{NO_ACCESS}</p>
      )}
    </div>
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
            return (
              <>
                <p>{CANCELLED_NOT_EDITABLE}</p>
                <BackToEvents />
              </>
            );
          }
          return <EventForm key={event.id} event={event} />;
        }}
      </LoadEvent>
    </ManagementScreen>
  );
}
