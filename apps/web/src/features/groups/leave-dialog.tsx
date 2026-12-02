import {
  postApiGroupsByIdMembersByAthleteIdLeaveMutation,
  type Group,
  type GroupMember,
} from '@escolinha/api-client';
import { useMutation } from '@tanstack/react-query';
import { useId, useState, type FormEvent } from 'react';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { todayInBrazil } from '@/lib/format-day';
import { groupErrorMessage } from './labels';
import { DialogActions, FormError } from './ui-parts';
import { useInvalidateGroups } from './use-groups';

/**
 * Asks on which day the athlete left (today by default). Removing on the day they were added is
 * an undo of a wrong add: the stay is deleted instead of closed (M5-D16).
 */
export function LeaveDialog({
  group,
  member,
  onClose,
}: {
  group: Group;
  member: GroupMember;
  onClose: () => void;
}) {
  const dateId = useId();
  const today = todayInBrazil();
  const invalidate = useInvalidateGroups();
  const [leftAt, setLeftAt] = useState(today);
  const [problem, setProblem] = useState<string | null>(null);
  const leave = useMutation({
    ...postApiGroupsByIdMembersByAthleteIdLeaveMutation(),
    // Runs even when the dialog was closed while saving.
    onSuccess: () => void invalidate(),
  });

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    leave.reset();
    if (leftAt === '') return setProblem('Informe a data de saída.');
    setProblem(null);
    leave.mutate(
      { path: { id: group.id, athleteId: member.athleteId }, body: { leftAt } },
      { onSuccess: () => onClose() },
    );
  }

  const message = problem ?? (leave.isError ? groupErrorMessage(leave.error) : null);

  return (
    <Dialog title={`Remover ${member.fullName} de ${group.name}?`} onClose={onClose}>
      <form noValidate onSubmit={onSubmit} className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <Label htmlFor={dateId}>Data de saída</Label>
          <Input
            id={dateId}
            type="date"
            min={member.joinedAt}
            max={today}
            value={leftAt}
            onChange={(event) => setLeftAt(event.target.value)}
          />
        </div>
        {leftAt === member.joinedAt && (
          <p className="text-sm text-muted-foreground">
            Remover no mesmo dia da entrada desfaz a entrada: ela não fica no histórico.
          </p>
        )}
        {message && <FormError>{message}</FormError>}
        <DialogActions
          submitLabel="Remover"
          pendingLabel="Removendo…"
          pending={leave.isPending}
          onCancel={onClose}
        />
      </form>
    </Dialog>
  );
}
