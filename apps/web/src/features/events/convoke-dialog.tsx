import {
  getApiAthletesPickerOptions,
  getApiGroupsOptions,
  postApiEventsByIdConvocationsMutation,
  type ConvocationResult,
} from '@escolinha/api-client';
import { keepPreviousData, useMutation, useQuery } from '@tanstack/react-query';
import { useId, useState, type FormEvent, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { athleteCount } from '@/features/groups/labels';
import { DialogActions, FormError, LoadingNote, RetryNote } from '@/features/groups/ui-parts';
import { useDebounced } from '@/features/groups/use-groups';
import { useInvalidateParticipants } from './event-queries';
import { ACTION_ERROR, convokedLabel, eventErrorMessage, skippedReasonLabels } from './labels';

const PAGE_SIZE = 20;

/** A set of chosen ids that survives searching and changing pages. */
function useChosen() {
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  const toggle = (id: string, checked: boolean) =>
    setChosen((current) => {
      const next = new Set(current);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
  return [chosen, toggle] as const;
}

function Choice({
  name,
  detail,
  checked,
  onChange,
}: {
  name: string;
  detail: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <li>
      <label className="flex min-h-11 items-center gap-3 py-1">
        <Checkbox checked={checked} onCheckedChange={onChange} />
        <span className="flex min-w-0 flex-col">
          <span className="break-words font-medium">{name}</span>
          <span className="text-sm text-muted-foreground">{detail}</span>
        </span>
      </label>
    </li>
  );
}

function Groups({
  chosen,
  onToggle,
}: {
  chosen: ReadonlySet<string>;
  onToggle: (id: string, checked: boolean) => void;
}) {
  const groups = useQuery({ ...getApiGroupsOptions({ query: { active: 'true' } }), retry: false });
  if (groups.isError) {
    return (
      <RetryNote
        message="Não foi possível carregar os grupos."
        onRetry={() => void groups.refetch()}
      />
    );
  }
  if (groups.isPending) return <LoadingNote />;
  if (groups.data.length === 0) {
    return <p className="text-sm text-muted-foreground">Nenhum grupo ativo.</p>;
  }
  return (
    <ul className="flex flex-col">
      {groups.data.map((group) => (
        <Choice
          key={group.id}
          name={group.name}
          detail={athleteCount(group.memberCount)}
          checked={chosen.has(group.id)}
          onChange={(checked) => onToggle(group.id, checked)}
        />
      ))}
    </ul>
  );
}

/** Athletes by name from `GET /athletes/picker` (M5-D2), as when adding members to a group. */
function Athletes({
  chosen,
  onToggle,
}: {
  chosen: ReadonlySet<string>;
  onToggle: (id: string, checked: boolean) => void;
}) {
  const id = useId();
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const term = useDebounced(search.trim(), 300);
  const picker = useQuery({
    ...getApiAthletesPickerOptions({
      query: { page, pageSize: PAGE_SIZE, ...(term !== '' && { search: term }) },
    }),
    placeholderData: keepPreviousData,
    retry: false,
  });
  const pages = Math.max(1, Math.ceil((picker.data?.total ?? 0) / PAGE_SIZE));

  let list: ReactNode;
  if (picker.isError) {
    list = (
      <RetryNote
        message="Não foi possível carregar os atletas."
        onRetry={() => void picker.refetch()}
      />
    );
  } else if (picker.isPending) {
    list = <LoadingNote />;
  } else if (picker.data.athletes.length === 0) {
    list = <p className="text-sm text-muted-foreground">Nenhum atleta encontrado.</p>;
  } else {
    list = (
      <>
        <ul className="flex flex-col">
          {picker.data.athletes.map((athlete) => (
            <Choice
              key={athlete.id}
              name={athlete.fullName}
              detail={[athlete.category?.name, athlete.technicalLevel?.name]
                .filter(Boolean)
                .join(' · ')}
              checked={chosen.has(athlete.id)}
              onChange={(checked) => onToggle(athlete.id, checked)}
            />
          ))}
        </ul>
        {pages > 1 && (
          <nav aria-label="Páginas" className="flex items-center justify-between gap-3">
            <Button
              type="button"
              variant="secondary"
              disabled={page <= 1}
              onClick={() => setPage(page - 1)}
            >
              Anterior
            </Button>
            <p className="text-sm text-muted-foreground">
              Página {page} de {pages}
            </p>
            <Button
              type="button"
              variant="secondary"
              disabled={page >= pages}
              onClick={() => setPage(page + 1)}
            >
              Próxima
            </Button>
          </nav>
        )}
      </>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor={id}>Buscar atleta por nome</Label>
      <Input
        id={id}
        type="search"
        autoComplete="off"
        maxLength={120}
        value={search}
        onChange={(change) => {
          setSearch(change.target.value);
          setPage(1);
        }}
        onClear={() => {
          setSearch('');
          setPage(1);
        }}
      />
      {list}
    </div>
  );
}

/** Who was added and who was left out, with the reason (M7-D6). */
function Outcome({ result, onClose }: { result: ConvocationResult; onClose: () => void }) {
  return (
    <div className="flex flex-col gap-4">
      <p role="status" className="font-medium">
        {convokedLabel(result.added.length)}
      </p>
      {result.skipped.length > 0 && (
        <div className="flex flex-col gap-2">
          <h3 className="font-semibold">Ficaram de fora</h3>
          <ul aria-label="Ficaram de fora" className="flex flex-col gap-2">
            {result.skipped.map((skipped) => (
              <li
                key={skipped.athleteId}
                aria-label={skipped.name}
                className="flex flex-col rounded-md border border-border p-3"
              >
                <span className="break-words font-medium">{skipped.name}</span>
                <span className="text-sm">{skippedReasonLabels[skipped.reason]}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      <Button type="button" onClick={onClose}>
        Concluir
      </Button>
    </div>
  );
}

/** Convokes groups (their members today) and athletes (M7-D6). */
export function ConvokeDialog({ eventId, onClose }: { eventId: string; onClose: () => void }) {
  const invalidate = useInvalidateParticipants();
  const [groupIds, toggleGroup] = useChosen();
  const [athleteIds, toggleAthlete] = useChosen();
  const convoke = useMutation({
    ...postApiEventsByIdConvocationsMutation(),
    onSettled: invalidate,
  });

  function submit(e: FormEvent) {
    e.preventDefault();
    convoke.mutate({
      path: { id: eventId },
      body: { groupIds: [...groupIds], athleteIds: [...athleteIds] },
    });
  }

  return (
    <Dialog title="Convocar" onClose={onClose}>
      {convoke.data ? (
        <Outcome result={convoke.data} onClose={onClose} />
      ) : (
        <div className="flex flex-col gap-4">
          <fieldset className="flex min-w-0 flex-col gap-1">
            <legend className="font-semibold">Grupos</legend>
            <p className="text-sm text-muted-foreground">
              Entram os atletas que estão no grupo hoje.
            </p>
            <Groups chosen={groupIds} onToggle={toggleGroup} />
          </fieldset>
          <fieldset className="flex min-w-0 flex-col gap-1">
            <legend className="font-semibold">Atletas</legend>
            <Athletes chosen={athleteIds} onToggle={toggleAthlete} />
          </fieldset>
          {/* Only the actions are in the form: a "Tentar novamente" above never submits it. */}
          <form noValidate onSubmit={submit} className="flex flex-col gap-4">
            {convoke.isError && (
              <FormError>{eventErrorMessage(convoke.error, ACTION_ERROR)}</FormError>
            )}
            <DialogActions
              submitLabel="Convocar"
              pendingLabel="Convocando…"
              pending={convoke.isPending}
              disabled={groupIds.size + athleteIds.size === 0}
              onCancel={onClose}
            />
          </form>
        </div>
      )}
    </Dialog>
  );
}
