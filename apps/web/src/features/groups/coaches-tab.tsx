import {
  getApiCoachesOptions,
  putApiGroupsByIdCoachesMutation,
  type Group,
} from '@escolinha/api-client';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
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
 * The group's coaches, all with the same rights. Anyone who manages the group edits the list in
 * place and saves it as a whole (`PUT /groups/:id/coaches`). A coach who lost the role stays
 * listed and flagged; the list can be saved with or without them.
 */
export function CoachesTab({ group, canManage }: { group: Group; canManage: boolean }) {
  const invalidate = useInvalidateGroups();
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

  const available = useQuery({ ...getApiCoachesOptions(), enabled: canManage, retry: false });
  const reread = useRef(Promise.resolve());
  const save = useMutation({
    ...putApiGroupsByIdCoachesMutation(),
    // Here and not on `mutate`: this runs even when the draft was discarded or the tab left.
    onSuccess: () => {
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

  function onSave() {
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
            setNote('Treinadores salvos.');
          });
        },
      },
    );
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
                    variant="outline"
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
              <Button variant="outline" onClick={() => void available.refetch()}>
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
                  variant="outline"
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
              <Button variant="outline" onClick={discard}>
                Descartar
              </Button>
            )}
          </div>
        </>
      )}
    </div>
  );
}
