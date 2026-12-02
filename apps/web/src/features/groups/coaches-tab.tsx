import {
  getApiCoachesOptions,
  putApiGroupsByIdCoachesMutation,
  type Group,
} from '@escolinha/api-client';
import { GROUP_COACH_ROLES, groupCoachRoleLabels, type GroupCoachRole } from '@escolinha/shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { groupErrorMessage, LEAD_REQUIRED_MESSAGE } from './labels';
import { Badge, FormError, StatusNote } from './ui-parts';
import { useInvalidateGroups } from './use-groups';

interface Entry {
  coachId: string;
  name: string;
  role: GroupCoachRole;
  /** False for a coach who lost the coach role: the group keeps them until someone removes them. */
  active: boolean;
}

const sameList = (a: readonly Entry[], b: readonly Entry[]) =>
  a.length === b.length &&
  a.every((entry, index) => entry.coachId === b[index]?.coachId && entry.role === b[index]?.role);

function Flag({ entry }: { entry: Entry }) {
  return entry.active ? null : <Badge tone="danger">Perdeu o papel de treinador(a)</Badge>;
}

/**
 * The group's lead and assistants. Anyone who manages the group edits the list in place and saves
 * it as a whole (`PUT /groups/:id/coaches`). A coach who lost the role stays listed and flagged;
 * the list can be saved with or without them, but needs one usable lead.
 */
export function CoachesTab({ group, canManage }: { group: Group; canManage: boolean }) {
  const invalidate = useInvalidateGroups();
  const saved: Entry[] = group.coaches.map(({ coachId, name, role, active }) => ({
    coachId,
    name,
    role,
    active,
  }));
  const [edited, setEdited] = useState<Entry[] | null>(null);
  const [choice, setChoice] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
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
    setProblem(null);
    setNote(null);
    save.reset();
  }

  const discard = () => change(null);

  function include() {
    const coach = available.data?.find((candidate) => candidate.id === choice);
    if (!coach) return;
    const hasLead = draft.some((entry) => entry.role === 'lead' && entry.active);
    change([
      ...draft,
      { coachId: coach.id, name: coach.name, role: hasLead ? 'assistant' : 'lead', active: true },
    ]);
    setChoice('');
  }

  function onSave() {
    if (draft.length > 0 && !draft.some((entry) => entry.role === 'lead' && entry.active)) {
      setProblem(LEAD_REQUIRED_MESSAGE);
      return;
    }
    setProblem(null);
    save.mutate(
      {
        path: { id: group.id },
        body: { coaches: draft.map(({ coachId, role }) => ({ coachId, role })) },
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
  const message = problem ?? (save.isError ? groupErrorMessage(save.error) : null);

  return (
    <div className="flex flex-col gap-3 pt-3">
      {draft.length === 0 ? (
        <p className="text-muted-foreground">Este grupo ainda não tem treinador(a).</p>
      ) : (
        <ul aria-label="Treinadores do grupo" className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {draft.map((entry) => (
            <li key={entry.coachId} aria-label={entry.name}>
              <Card className="flex flex-col gap-2">
                <p className="flex flex-wrap items-center gap-2 font-semibold">
                  <span className="min-w-0 break-words">{entry.name}</span>
                  <Flag entry={entry} />
                </p>
                {canManage ? (
                  <div className="flex items-end gap-2">
                    <div className="flex min-w-0 flex-1 flex-col gap-1">
                      <Label htmlFor={`role-${entry.coachId}`}>Função de {entry.name}</Label>
                      <Select
                        id={`role-${entry.coachId}`}
                        value={entry.role}
                        onChange={(event) =>
                          change(
                            draft.map((other) =>
                              other.coachId === entry.coachId
                                ? { ...other, role: event.target.value as GroupCoachRole }
                                : other,
                            ),
                          )
                        }
                      >
                        {GROUP_COACH_ROLES.map((role) => (
                          <option key={role} value={role}>
                            {groupCoachRoleLabels[role]}
                          </option>
                        ))}
                      </Select>
                    </div>
                    <Button
                      variant="outline"
                      className="shrink-0"
                      aria-label={`Remover ${entry.name}`}
                      onClick={() =>
                        change(draft.filter((other) => other.coachId !== entry.coachId))
                      }
                    >
                      Remover
                    </Button>
                  </div>
                ) : (
                  <p className="text-sm text-muted-foreground">
                    {groupCoachRoleLabels[entry.role]}
                  </p>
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
