import {
  getApiAthletesPickerOptions,
  postApiGroupsByIdMembersMutation,
  type AddGroupMembersResult,
  type AthletePickerItem,
  type Group,
} from '@escolinha/api-client';
import { keepPreviousData, useMutation, useQuery } from '@tanstack/react-query';
import { useId, useState, type FormEvent, type ReactNode } from 'react';
import { DateField } from '@/components/ui/date-field';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { todayInBrazil } from '@/lib/format-day';
import { athleteCount, groupErrorMessage, memberOutcomeLabels } from './labels';
import { DialogActions, FormError, LoadingNote, RetryNote } from './ui-parts';
import { modalityOptions, useDebounced, useGroupCatalogs, useInvalidateGroups } from './use-groups';

const PAGE_SIZE = 20;

function pickerMeta(athlete: AthletePickerItem): string {
  return [
    athlete.category?.name,
    athlete.technicalLevel?.name,
    ...athlete.modalities.map((modality) => modality.name),
  ]
    .filter(Boolean)
    .join(' · ');
}

function Field({ label, id, children }: { label: string; id: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <Label htmlFor={id}>{label}</Label>
      {children}
    </div>
  );
}

/** What happened to each athlete of the request, in words. */
function OutcomeList({
  result,
  names,
  onDone,
}: {
  result: AddGroupMembersResult;
  names: ReadonlyMap<string, string>;
  onDone: () => void;
}) {
  return (
    <div className="flex flex-col gap-4">
      <ul aria-label="Resultado" className="flex flex-col gap-2">
        {result.results.map(({ athleteId, result: outcome }) => {
          const name = names.get(athleteId) ?? 'Atleta';
          return (
            <li
              key={athleteId}
              aria-label={name}
              className="flex flex-col gap-0.5 rounded-md border border-border p-3"
            >
              <span className="font-semibold">{name}</span>
              <span className={outcome === 'added' ? 'text-sm text-success' : 'text-sm'}>
                {memberOutcomeLabels[outcome]}
              </span>
            </li>
          );
        })}
      </ul>
      <Button onClick={onDone}>Concluir</Button>
    </div>
  );
}

/**
 * Adds athletes to the group. The candidates come from `GET /athletes/picker` (name, category,
 * level and modalities only), which a coach may call for athletes outside their groups.
 * The selection survives searching, filtering and changing pages.
 */
export function AddMembersDialog({ group, onClose }: { group: Group; onClose: () => void }) {
  const ids = useId();
  const today = todayInBrazil();
  const invalidate = useInvalidateGroups();
  const catalogs = useGroupCatalogs();
  const [search, setSearch] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [levelId, setLevelId] = useState('');
  const [modalityId, setModalityId] = useState('');
  const [page, setPage] = useState(1);
  const [joinedAt, setJoinedAt] = useState('');
  const [selected, setSelected] = useState<ReadonlyMap<string, string>>(new Map());
  const [result, setResult] = useState<{
    outcome: AddGroupMembersResult;
    names: ReadonlyMap<string, string>;
  } | null>(null);
  const term = useDebounced(search.trim(), 300);

  const picker = useQuery({
    ...getApiAthletesPickerOptions({
      query: {
        page,
        pageSize: PAGE_SIZE,
        ...(term !== '' && { search: term }),
        ...(categoryId !== '' && { categoryId }),
        ...(levelId !== '' && { technicalLevelId: levelId }),
        ...(modalityId !== '' && { modalityId }),
      },
    }),
    placeholderData: keepPreviousData,
    retry: false,
  });
  const add = useMutation({
    ...postApiGroupsByIdMembersMutation(),
    // Here and not on `mutate`: this runs even when the dialog was closed while saving.
    onSuccess: () => void invalidate(),
  });

  function toggle(athlete: AthletePickerItem, checked: boolean) {
    const next = new Map(selected);
    if (checked) next.set(athlete.id, athlete.fullName);
    else next.delete(athlete.id);
    setSelected(next);
  }

  function changeFilter(set: (value: string) => void) {
    return (value: string) => {
      set(value);
      setPage(1);
    };
  }

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (selected.size === 0) return;
    add.reset();
    const names = selected;
    add.mutate(
      {
        path: { id: group.id },
        // Without a date the API uses today in Rio Verde.
        body: { athleteIds: [...names.keys()], ...(joinedAt !== '' && { joinedAt }) },
      },
      { onSuccess: (outcome) => setResult({ outcome, names }) },
    );
  }

  const count = selected.size;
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
    list = <p className="text-muted-foreground">Nenhum atleta encontrado.</p>;
  } else {
    list = (
      <>
        <ul
          aria-label="Atletas para adicionar"
          className={picker.isPlaceholderData ? 'flex flex-col opacity-60' : 'flex flex-col'}
        >
          {picker.data.athletes.map((athlete) => (
            <li key={athlete.id}>
              <label className="flex min-h-11 items-center gap-3 py-1 text-base">
                <Checkbox
                  checked={selected.has(athlete.id)}
                  onCheckedChange={(checked) => toggle(athlete, checked)}
                />
                <span className="flex min-w-0 flex-col">
                  <span className="break-words font-medium">{athlete.fullName}</span>
                  <span className="text-sm text-muted-foreground">{pickerMeta(athlete)}</span>
                </span>
              </label>
            </li>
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

  if (result) {
    return (
      <Dialog title="Adicionar atletas" onClose={onClose}>
        <OutcomeList result={result.outcome} names={result.names} onDone={onClose} />
      </Dialog>
    );
  }

  return (
    <Dialog title="Adicionar atletas" onClose={onClose}>
      <form noValidate onSubmit={onSubmit} className="flex flex-col gap-4">
        <Field label="Buscar por nome" id={`${ids}-search`}>
          <Input
            id={`${ids}-search`}
            type="search"
            autoComplete="off"
            maxLength={120}
            value={search}
            onChange={(event) => {
              setSearch(event.target.value);
              setPage(1);
            }}
            onClear={() => {
              setSearch('');
              setPage(1);
            }}
          />
        </Field>
        {catalogs.ready && (
          <div className="grid grid-cols-1 gap-3">
            <Field label="Categoria" id={`${ids}-category`}>
              <Select
                id={`${ids}-category`}
                value={categoryId}
                onChange={(event) => changeFilter(setCategoryId)(event.target.value)}
              >
                <option value="">Todas</option>
                {catalogs.categories.map((category) => (
                  <option key={category.id} value={category.id}>
                    {category.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Nível" id={`${ids}-level`}>
              <Select
                id={`${ids}-level`}
                value={levelId}
                onChange={(event) => changeFilter(setLevelId)(event.target.value)}
              >
                <option value="">Todos</option>
                {catalogs.levels.map((level) => (
                  <option key={level.id} value={level.id}>
                    {level.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Modalidade" id={`${ids}-modality`}>
              <Select
                id={`${ids}-modality`}
                value={modalityId}
                onChange={(event) => changeFilter(setModalityId)(event.target.value)}
              >
                <option value="">Todas</option>
                {modalityOptions(catalogs.modalities).map((modality) => (
                  <option key={modality.id} value={modality.id}>
                    {modality.label}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
        )}
        {list}
        {count > 0 && (
          <p role="status" className="text-sm font-medium">
            {count === 1 ? '1 atleta selecionado' : `${count} atletas selecionados`}
          </p>
        )}
        <Field label="Data de entrada (opcional)" id={`${ids}-date`}>
          <DateField
            id={`${ids}-date`}
            max={today}
            value={joinedAt}
            onChange={(event) => setJoinedAt(event.target.value)}
          />
        </Field>
        <p className="-mt-2 text-sm text-muted-foreground">Em branco, vale hoje.</p>
        {add.isError && <FormError>{groupErrorMessage(add.error)}</FormError>}
        <DialogActions
          submitLabel={count === 0 ? 'Adicionar atletas' : `Adicionar ${athleteCount(count)}`}
          pendingLabel="Adicionando…"
          pending={add.isPending}
          disabled={count === 0}
          onCancel={onClose}
        />
      </form>
    </Dialog>
  );
}
