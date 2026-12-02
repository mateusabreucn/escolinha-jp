import {
  getApiGroupsByIdSuggestionsOptions,
  postApiGroupsByIdMembersMutation,
  type Group,
} from '@escolinha/api-client';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { groupErrorMessage, memberOutcomeSentence } from './labels';
import { FormError, LoadingNote, RetryNote, StatusNote } from './ui-parts';
import { useInvalidateGroups } from './use-groups';

/**
 * Athletes who match the group's hints (category, level, modalities) and are not in it yet, with
 * "Adicionar" to put one in with one tap.
 */
export function SuggestionsTab({ group, canManage }: { group: Group; canManage: boolean }) {
  const invalidate = useInvalidateGroups();
  const [note, setNote] = useState<string | null>(null);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const query = useQuery({
    ...getApiGroupsByIdSuggestionsOptions({ path: { id: group.id } }),
    retry: false,
  });
  const add = useMutation({
    ...postApiGroupsByIdMembersMutation(),
    // Here and not on `mutate`: this runs even when the tab was left while adding.
    onSuccess: () => void invalidate(),
  });

  function addAthlete(athleteId: string, name: string) {
    setNote(null);
    setPendingId(athleteId);
    add.reset();
    add.mutate(
      { path: { id: group.id }, body: { athleteIds: [athleteId] } },
      {
        onSuccess: ({ results }) => {
          const outcome = results.find((entry) => entry.athleteId === athleteId)?.result;
          if (outcome) setNote(memberOutcomeSentence(name, outcome));
        },
        onSettled: () => setPendingId(null),
      },
    );
  }

  let body: ReactNode;
  if (query.isError) {
    body = (
      <RetryNote
        message="Não foi possível carregar as sugestões."
        onRetry={() => void query.refetch()}
      />
    );
  } else if (query.isPending) {
    body = <LoadingNote />;
  } else if (query.data.athletes.length === 0) {
    body = (
      <div className="flex flex-col gap-1">
        <p className="text-muted-foreground">Nenhuma sugestão por enquanto.</p>
        <p className="text-sm text-muted-foreground">
          As sugestões seguem as dicas do grupo: categoria, nível e modalidades.
        </p>
      </div>
    );
  } else {
    body = (
      <ul aria-label="Atletas sugeridos" className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {query.data.athletes.map((athlete) => {
          const meta = [athlete.category?.name, athlete.technicalLevel?.name]
            .filter(Boolean)
            .join(' · ');
          return (
            <li key={athlete.athleteId} aria-label={athlete.fullName}>
              <Card className="flex items-center justify-between gap-3">
                <div className="flex min-w-0 flex-col gap-1">
                  <p className="break-words font-semibold">{athlete.fullName}</p>
                  {meta !== '' && <p className="text-sm text-muted-foreground">{meta}</p>}
                </div>
                {canManage && (
                  <Button
                    className="shrink-0"
                    aria-label={`Adicionar ${athlete.fullName}`}
                    disabled={pendingId !== null}
                    onClick={() => addAthlete(athlete.athleteId, athlete.fullName)}
                  >
                    {pendingId === athlete.athleteId ? 'Adicionando…' : 'Adicionar'}
                  </Button>
                )}
              </Card>
            </li>
          );
        })}
      </ul>
    );
  }

  return (
    <div className="flex flex-col gap-3 pt-3">
      {note && <StatusNote>{note}</StatusNote>}
      {add.isError && <FormError>{groupErrorMessage(add.error)}</FormError>}
      {body}
    </div>
  );
}
