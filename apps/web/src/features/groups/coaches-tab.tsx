import {
  getApiCoachesOptions,
  getApiGroupsByIdQueryKey,
  putApiGroupsByIdCoachesMutation,
  type Group,
} from '@escolinha/api-client';
import { can, type Actor } from '@escolinha/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { useCurrentActor } from '@/features/auth/use-current-actor';
import { groupRefOf } from './group-ref';
import { groupErrorMessage } from './labels';
import { Badge, FormError, StatusNote } from './ui-parts';
import { useInvalidateGroups } from './use-groups';

interface Entry {
  coachId: string;
  name: string;
  /** False for a coach who lost the coach role: the group keeps them until someone removes them. */
  active: boolean;
}

const sameList = (a: readonly Entry[], b: readonly Entry[]) =>
  a.length === b.length && a.every((entry, index) => entry.coachId === b[index]?.coachId);

function Flag({ entry }: { entry: Entry }) {
  return entry.active ? null : <Badge tone="danger">Perdeu o papel de treinador(a)</Badge>;
}

/**
 * Asked before a coach saves a list without themself. Management and admin go on managing the
 * group afterwards, so they are told only what changes for them.
 */
function LeaveGroupDialog({
  group,
  actor,
  coachId,
  onConfirm,
  onClose,
}: {
  group: Group;
  actor: Actor;
  coachId: string;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const without = group.coaches.filter((coach) => coach.coachId !== coachId);
  const keepsManaging = can(
    actor,
    'groups.manageCoaches',
    groupRefOf({ id: group.id, coaches: without }),
  );
  return (
    <Dialog title="Sair do grupo?" role="alertdialog" onClose={onClose}>
      <div className="flex flex-col gap-4">
        <p className="text-sm">
          {keepsManaging
            ? 'Você deixará de ser treinador(a) deste grupo.'
            : 'Você deixará de gerenciar este grupo.'}
        </p>
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="button" onClick={onConfirm}>
            Salvar e sair do grupo
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

/**
 * The group's coaches, all with the same rights. Anyone who manages the group edits the list in
 * place and saves it as a whole (`PUT /groups/:id/coaches`). A coach who lost the role stays
 * listed and flagged; the list can be saved with or without them. Saving a list without oneself
 * asks first; `onSaved` tells the page whether the signed-in coach left.
 */
export function CoachesTab({
  group,
  canManage,
  onSaved,
}: {
  group: Group;
  canManage: boolean;
  onSaved: (left: boolean) => void;
}) {
  const invalidate = useInvalidateGroups();
  const queryClient = useQueryClient();
  const { actor } = useCurrentActor();
  const saved: Entry[] = group.coaches.map(({ coachId, name, active }) => ({
    coachId,
    name,
    active,
  }));
  const [edited, setEdited] = useState<Entry[] | null>(null);
  const [choice, setChoice] = useState('');
  const [note, setNote] = useState<string | null>(null);
  const draft = edited ?? saved;
  const dirty = edited !== null && !sameList(edited, saved);
  const mine = group.coaches.find((coach) => coach.active && coach.userId === actor?.userId);
  const leaving = mine !== undefined && !draft.some((entry) => entry.coachId === mine.coachId);
  const [confirming, setConfirming] = useState(false);
  const left = useRef(false);

  const available = useQuery({ ...getApiCoachesOptions(), enabled: canManage, retry: false });
  const reread = useRef(Promise.resolve());
  const save = useMutation({
    ...putApiGroupsByIdCoachesMutation(),
    // Here and not on `mutate`: this runs even when the draft was discarded or the tab left.
    onSuccess: (updated) => {
      // Having left, what the page offers changes: show the returned group with the note.
      if (left.current) {
        queryClient.setQueryData(getApiGroupsByIdQueryKey({ path: { id: group.id } }), updated);
      }
      onSaved(left.current);
      reread.current = invalidate();
    },
  });

  function change(next: Entry[] | null) {
    setEdited(next);
    setNote(null);
    save.reset();
  }

  const discard = () => change(null);

  function include() {
    const coach = available.data?.find((candidate) => candidate.id === choice);
    if (!coach) return;
    change([...draft, { coachId: coach.id, name: coach.name, active: true }]);
    setChoice('');
  }

  function send() {
    setConfirming(false);
    left.current = leaving;
    save.mutate(
      {
        path: { id: group.id },
        body: { coaches: draft.map(({ coachId }) => ({ coachId })) },
      },
      {
        // The saved list shows once the group has been read again, so nothing flickers back.
        onSuccess: () => {
          void reread.current.then(() => {
            setEdited(null);
            // The page's own note says it when the coach left.
            if (!left.current) setNote('Treinadores salvos.');
          });
        },
      },
    );
  }

  function onSave() {
    if (leaving) setConfirming(true);
    else send();
  }

  const candidates = (available.data ?? []).filter(
    (candidate) => !draft.some((entry) => entry.coachId === candidate.id),
  );
  const message = save.isError ? groupErrorMessage(save.error) : null;

  return (
    <div className="flex flex-col gap-3 pt-3">
      {draft.length === 0 ? (
        <p className="text-muted-foreground">Este grupo ainda não tem treinador(a).</p>
      ) : (
        <ul aria-label="Treinadores do grupo" className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {draft.map((entry) => (
            <li key={entry.coachId} aria-label={entry.name}>
              <Card className="flex items-center justify-between gap-2">
                <p className="flex min-w-0 flex-wrap items-center gap-2 font-semibold">
                  <span className="min-w-0 break-words">{entry.name}</span>
                  <Flag entry={entry} />
                </p>
                {canManage && (
                  <Button
                    variant="secondary"
                    className="shrink-0"
                    aria-label={`Remover ${entry.name}`}
                    onClick={() => change(draft.filter((other) => other.coachId !== entry.coachId))}
                  >
                    Remover
                  </Button>
                )}
              </Card>
            </li>
          ))}
        </ul>
      )}

      {canManage && (
        <>
          {available.isError ? (
            <div role="alert" className="flex flex-col items-start gap-2">
              <p>Não foi possível carregar a lista de treinadores(as).</p>
              <Button variant="secondary" onClick={() => void available.refetch()}>
                Tentar novamente
              </Button>
            </div>
          ) : (
            available.data && (
              <div className="flex items-end gap-2">
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <Label htmlFor="coach-choice">Adicionar treinador(a)</Label>
                  <Select
                    id="coach-choice"
                    value={choice}
                    onChange={(event) => setChoice(event.target.value)}
                  >
                    <option value="">Escolha…</option>
                    {candidates.map((candidate) => (
                      <option key={candidate.id} value={candidate.id}>
                        {candidate.name}
                      </option>
                    ))}
                  </Select>
                </div>
                <Button
                  variant="secondary"
                  className="shrink-0"
                  disabled={choice === ''}
                  onClick={include}
                >
                  Incluir
                </Button>
              </div>
            )
          )}
          {message && <FormError>{message}</FormError>}
          {note && <StatusNote>{note}</StatusNote>}
          <div className="flex flex-col gap-2 sm:flex-row">
            <Button disabled={!dirty || save.isPending} onClick={onSave}>
              {save.isPending ? 'Salvando…' : 'Salvar treinadores'}
            </Button>
            {dirty && (
              <Button variant="secondary" onClick={discard}>
                Descartar
              </Button>
            )}
          </div>
        </>
      )}
      {confirming && actor !== null && mine !== undefined && (
        <LeaveGroupDialog
          group={group}
          actor={actor}
          coachId={mine.coachId}
          onConfirm={send}
          onClose={() => setConfirming(false)}
        />
      )}
    </div>
  );
}
