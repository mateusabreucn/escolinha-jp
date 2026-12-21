import { putApiParticipationsByIdRsvpMutation } from '@escolinha/api-client';
import { participationWarningLabels, rsvpLabels } from '@escolinha/shared';
import { useMutation } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { toast } from '@/components/ui/sonner';
import { Badge } from '@/features/groups/ui-parts';
import { cn } from '@/lib/utils';
import { AuthorizationUpload } from './authorization-upload';
import { ChecklistFields } from './checklist-fields';
import type { StaffEvent } from './event-details';
import { useInvalidateParticipants } from './event-queries';
import { ACTION_ERROR, eventErrorMessage } from './labels';
import { hasChecklist, type ParticipantRow } from './pending';

const ANSWERS = ['yes', 'no'] as const;

/** "Vou" / "Não vou" recorded for the family: staff and coaches may at any time (M7-D7). */
function Answer({ row, open }: { row: ParticipantRow; open: boolean }) {
  const invalidate = useInvalidateParticipants();
  // On the hook and not on `mutate`: this runs even when the card left the filtered list.
  const answer = useMutation({
    ...putApiParticipationsByIdRsvpMutation(),
    onSettled: invalidate,
    onError: (error) => toast.error(eventErrorMessage(error, ACTION_ERROR)),
  });

  return (
    <div className="flex flex-col gap-1">
      <div
        role="group"
        aria-label={`Resposta de ${row.name}`}
        className="flex flex-wrap items-center gap-2"
      >
        <span className="text-sm text-muted-foreground">Resposta:</span>
        {(row.rsvp === 'pending' || !open) && (
          <span className="text-sm font-medium">{rsvpLabels[row.rsvp]}</span>
        )}
        {open &&
          ANSWERS.map((value) => (
            <Button
              key={value}
              type="button"
              variant="secondary"
              aria-pressed={row.rsvp === value}
              disabled={answer.isPending}
              className={cn(
                row.rsvp === value &&
                  'border-primary bg-primary text-primary-foreground hover:bg-primary',
              )}
              onClick={() =>
                answer.mutate({ path: { id: row.participationId }, body: { rsvp: value } })
              }
            >
              {rsvpLabels[value]}
            </Button>
          ))}
      </div>
    </div>
  );
}

export type ParticipantDialog = 'disciplines' | 'remove' | 'authorization';

export function ParticipantCard({
  event,
  row,
  onOpen,
}: {
  event: StaffEvent;
  row: ParticipantRow;
  onOpen: (dialog: ParticipantDialog) => void;
}) {
  const open = event.cancelledAt === null;
  const sent = hasChecklist(row) && row.travelAuthorization.status !== 'missing';

  return (
    <li aria-label={row.name} className="min-w-0">
      <Card className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="min-w-0 font-semibold [overflow-wrap:anywhere]">{row.name}</h3>
          {row.category && <Badge>{row.category.name}</Badge>}
          {row.athleteStatus === 'inactive' && <Badge tone="danger">Inativo</Badge>}
        </div>
        <Answer row={row} open={open} />
        <div className="text-sm">
          <p className="text-muted-foreground">Provas</p>
          <p className="[overflow-wrap:anywhere]">
            {row.disciplines.length === 0
              ? 'Nenhuma prova'
              : row.disciplines.map((discipline) => discipline.name).join(', ')}
          </p>
          {row.warnings.map((warning) => (
            <p key={warning} className="font-medium text-danger">
              {participationWarningLabels[warning]}
            </p>
          ))}
        </div>
        {hasChecklist(row) && <ChecklistFields row={row} />}
        {/* Only management's rows carry the authorization, so a coach never gets this. */}
        {hasChecklist(row) && (
          <AuthorizationUpload
            participationId={row.participationId}
            canUpload={
              open &&
              row.travelAuthorization.required &&
              ['missing', 'resubmit_requested'].includes(row.travelAuthorization.status)
            }
            label="Enviar autorização"
          />
        )}
        {(open || sent) && (
          <div className="flex flex-wrap gap-2">
            {sent && (
              <Button type="button" onClick={() => onOpen('authorization')}>
                Ver autorização
              </Button>
            )}
            {open && (
              <Button type="button" variant="secondary" onClick={() => onOpen('disciplines')}>
                Editar provas
              </Button>
            )}
            {/* The API refuses to remove who already sent a term (M7-D6). */}
            {open && !sent && (
              <Button
                type="button"
                variant="secondary"
                className="text-danger"
                onClick={() => onOpen('remove')}
              >
                Remover
              </Button>
            )}
          </div>
        )}
      </Card>
    </li>
  );
}
