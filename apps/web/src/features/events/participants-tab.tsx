import { getApiEventsByIdParticipationsOptions } from '@escolinha/api-client';
import { useQuery } from '@tanstack/react-query';
import { Plus, Users } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { EmptyState } from '@/components/ui/empty-state';
import { PageActions } from '@/components/ui/page';
import { readApiError } from '@/features/auth/api-error';
import { LoadingNote, RetryNote } from '@/features/groups/ui-parts';
import { AuthorizationDialog } from './authorization-dialog';
import { ConvokeDialog } from './convoke-dialog';
import { DisciplinesDialog } from './disciplines-dialog';
import type { StaffEvent } from './event-details';
import { NO_ACCESS, NO_PARTICIPANTS, PARTICIPANTS_ERROR } from './labels';
import { ParticipantCard, type ParticipantDialog } from './participant-card';
import { isPending, type ParticipantRow } from './pending';
import { RemoveParticipantDialog } from './remove-participant-dialog';

/**
 * The "Participantes" tab (spec M7 §4.2). The server's `view` decides what a card shows: only
 * management's `checklist` rows carry documents and authorizations. A cancelled event accepts no
 * change (M7-D8).
 */
export function ParticipantsTab({ event }: { event: StaffEvent }) {
  const [onlyPending, setOnlyPending] = useState(false);
  const [convoking, setConvoking] = useState(false);
  // Held here, not in the card: a dialog survives its card leaving "Só pendências".
  const [dialog, setDialog] = useState<{ kind: ParticipantDialog; id: string } | null>(null);
  const close = () => setDialog(null);
  const query = useQuery({
    ...getApiEventsByIdParticipationsOptions({ path: { id: event.id } }),
    retry: false,
  });
  const open = event.cancelledAt === null;

  const cards = (label: string, rows: readonly ParticipantRow[]) => (
    <ul aria-label={label} className="grid gap-3 xl:grid-cols-2">
      {rows.map((row) => (
        <ParticipantCard
          key={row.participationId}
          event={event}
          row={row}
          onOpen={(kind) => setDialog({ kind, id: row.participationId })}
        />
      ))}
    </ul>
  );

  const rowsRead: readonly ParticipantRow[] = query.data?.participants ?? [];
  const target = rowsRead.find((row) => row.participationId === dialog?.id);

  let body: ReactNode;
  if (query.data) {
    const all = rowsRead;
    const rows = onlyPending ? all.filter(isPending) : all;
    // On a competition, management reads who is not going apart (M7-D10).
    const apart = query.data.view === 'checklist' && event.type === 'external_competition';
    const going = apart ? rows.filter((row) => row.rsvp !== 'no') : rows;
    const absent = apart ? rows.filter((row) => row.rsvp === 'no') : [];
    body =
      all.length === 0 ? (
        <EmptyState
          icon={Users}
          title={NO_PARTICIPANTS}
          {...(open && { description: 'Use “Convocar” para chamar os atletas.' })}
        />
      ) : (
        <>
          <label className="flex min-h-11 items-center gap-3 text-base">
            <Checkbox checked={onlyPending} onCheckedChange={setOnlyPending} />
            Só pendências
          </label>
          {rows.length === 0 && <p className="text-muted-foreground">Nenhuma pendência.</p>}
          {going.length > 0 && cards('Participantes', going)}
          {absent.length > 0 && (
            <>
              <h2 className="text-lg font-semibold">Não vão</h2>
              {cards('Não vão', absent)}
            </>
          )}
        </>
      );
  } else if (query.isPending) {
    body = <LoadingNote />;
  } else if (readApiError(query.error)?.code === 'forbidden') {
    body = <p>{NO_ACCESS}</p>;
  } else {
    body = <RetryNote message={PARTICIPANTS_ERROR} onRetry={() => void query.refetch()} />;
  }

  return (
    <>
      {open && query.data && (
        <PageActions>
          <Button type="button" onClick={() => setConvoking(true)}>
            <Plus aria-hidden className="size-4" />
            Convocar
          </Button>
        </PageActions>
      )}
      {body}
      {convoking && <ConvokeDialog eventId={event.id} onClose={() => setConvoking(false)} />}
      {target && dialog?.kind === 'disciplines' && (
        <DisciplinesDialog event={event} row={target} onClose={close} />
      )}
      {target && dialog?.kind === 'remove' && (
        <RemoveParticipantDialog eventId={event.id} row={target} onClose={close} />
      )}
      {target && dialog?.kind === 'authorization' && (
        <AuthorizationDialog event={event} row={target} onClose={close} />
      )}
    </>
  );
}
