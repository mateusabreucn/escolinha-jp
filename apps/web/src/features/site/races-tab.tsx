import {
  deleteApiSiteRacesByIdMutation,
  getApiSiteRacesOptions,
  patchApiSiteSettingsMutation,
  type SiteRace,
} from '@escolinha/api-client';
import { useMutation, useQuery, keepPreviousData } from '@tanstack/react-query';
import { CalendarDays, Copy, Pencil, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { formatDay } from '@/lib/format-day';
import { Badge, FormError, LoadingNote, RetryNote, StatusNote } from '@/features/groups/ui-parts';
import { CopyRacesDialog } from './copy-races-dialog';
import { RACES_LOAD_ERROR, RACE_STATUS_LABELS, SAVED_MESSAGE, siteErrorMessage } from './labels';
import { RaceFormDialog } from './race-form-dialog';
import { ConfirmDeleteDialog, SampleBadge } from './site-parts';
import { useInvalidateSite } from './use-invalidate-site';

type Dialog =
  { kind: 'form'; race?: SiteRace } | { kind: 'delete'; race: SiteRace } | { kind: 'copy' };

function RaceCard({
  race,
  onEdit,
  onDelete,
}: {
  race: SiteRace;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const where = race.place ? `${race.city} · ${race.place}` : race.city;
  return (
    <article
      aria-label={race.title}
      className="flex min-w-0 flex-col overflow-hidden rounded-lg border border-border bg-background"
    >
      {race.imageUrl ? (
        <img
          src={race.imageUrl}
          alt={`Banner: ${race.title}`}
          className="aspect-[16/9] w-full bg-muted object-cover"
        />
      ) : (
        <p className="flex aspect-[16/9] items-center justify-center bg-muted px-3 text-center text-sm text-muted-foreground">
          Sem banner: a corrida não aparece no site.
        </p>
      )}
      <div className="flex min-w-0 flex-1 flex-col gap-3 p-3">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="min-w-0 text-base font-semibold [overflow-wrap:anywhere]">{race.title}</h3>
          {race.isSample && <SampleBadge />}
        </div>
        <div className="flex flex-col text-sm">
          <p className="font-medium">{formatDay(race.raceDate)}</p>
          <p className="text-muted-foreground">{where}</p>
        </div>
        {race.note && <p className="text-sm text-muted-foreground">{race.note}</p>}
        <div>
          <Badge tone={race.status === 'open' ? 'accent' : 'neutral'}>
            {RACE_STATUS_LABELS[race.status]}
          </Badge>
        </div>
        <div className="mt-auto flex flex-wrap gap-2">
          <Button
            type="button"
            variant="secondary"
            aria-label={`Editar ${race.title}`}
            onClick={onEdit}
          >
            <Pencil aria-hidden className="size-4" />
            Editar
          </Button>
          <Button
            type="button"
            variant="secondary"
            aria-label={`Excluir ${race.title}`}
            onClick={onDelete}
          >
            <Trash2 aria-hidden className="size-4" />
            Excluir
          </Button>
        </div>
      </div>
    </article>
  );
}

/** "Corridas" tab (M9-D2): the races of one circuit year, as the site shows them. */
export function RacesTab() {
  const invalidate = useInvalidateSite();
  const [selectedYear, setSelectedYear] = useState<number | null>(null);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [saved, setSaved] = useState(false);

  const races = useQuery({
    ...getApiSiteRacesOptions(selectedYear === null ? {} : { query: { year: selectedYear } }),
    retry: false,
    placeholderData: keepPreviousData,
  });
  const useYear = useMutation(patchApiSiteSettingsMutation());
  const remove = useMutation(deleteApiSiteRacesByIdMutation());

  if (races.isPending) return <LoadingNote />;
  if (races.isError && !races.data) {
    return <RetryNote message={RACES_LOAD_ERROR} onRetry={() => void races.refetch()} />;
  }
  const data = races.data;
  if (!data) return <LoadingNote />;

  const year = selectedYear ?? data.year;
  const switching = races.isPlaceholderData;
  const options = [...new Set([...data.years, year, Math.max(...data.years, year) + 1])].sort();
  const isActive = year === data.activeYear;
  const closeDialog = () => {
    setDialog(null);
    remove.reset();
  };

  const useYearError = useYear.error
    ? siteErrorMessage(useYear.error, 'Não foi possível trocar o ano do site. Tente novamente.')
    : null;

  return (
    <div className="flex flex-col gap-4 py-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end">
        <div className="flex flex-col gap-1">
          <Label htmlFor="site-year">Ano do circuito</Label>
          <Select
            id="site-year"
            value={year}
            onChange={(event) => {
              setSaved(false);
              setSelectedYear(Number(event.target.value));
            }}
          >
            {options.map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </Select>
        </div>
        {isActive ? (
          <p className="flex min-h-11 items-center gap-2 text-sm font-medium">
            <CalendarDays aria-hidden className="size-4" />
            Este é o ano mostrado no site.
          </p>
        ) : (
          <Button
            type="button"
            variant="secondary"
            disabled={useYear.isPending || switching}
            onClick={() => {
              setSaved(false);
              useYear.reset();
              useYear.mutate(
                { body: { activeCircuitYear: year } },
                {
                  onSuccess: () => {
                    void invalidate();
                    setSaved(true);
                  },
                },
              );
            }}
          >
            {useYear.isPending ? 'Salvando…' : 'Usar este ano no site'}
          </Button>
        )}
        <Button
          type="button"
          className="sm:ml-auto"
          onClick={() => {
            setSaved(false);
            setDialog({ kind: 'form' });
          }}
        >
          <Plus aria-hidden className="size-4" />
          Nova corrida
        </Button>
      </div>

      {saved && <StatusNote>{SAVED_MESSAGE}</StatusNote>}
      {useYearError && <FormError>{useYearError.message}</FormError>}

      {switching ? (
        <LoadingNote />
      ) : data.items.length === 0 ? (
        <div className="flex flex-col items-start gap-3">
          <p>Nenhuma corrida neste ano.</p>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          {data.items.map((race) => (
            <RaceCard
              key={race.id}
              race={race}
              onEdit={() => {
                setSaved(false);
                setDialog({ kind: 'form', race });
              }}
              onDelete={() => setDialog({ kind: 'delete', race })}
            />
          ))}
        </div>
      )}

      <div className="flex flex-col items-start gap-1">
        <Button
          type="button"
          variant="secondary"
          disabled={switching || data.items.length > 0}
          onClick={() => {
            setSaved(false);
            setDialog({ kind: 'copy' });
          }}
        >
          <Copy aria-hidden className="size-4" />
          Copiar corridas do ano anterior
        </Button>
        {data.items.length > 0 && (
          <p className="text-sm text-muted-foreground">
            Só é possível copiar para um ano sem corridas.
          </p>
        )}
      </div>

      {dialog?.kind === 'form' && (
        <RaceFormDialog
          {...(dialog.race && { race: dialog.race })}
          defaultYear={year}
          onSaved={() => setSaved(true)}
          onClose={closeDialog}
        />
      )}
      {dialog?.kind === 'copy' && (
        <CopyRacesDialog
          fromYear={year - 1}
          toYear={year}
          onSaved={() => setSaved(true)}
          onClose={closeDialog}
        />
      )}
      {dialog?.kind === 'delete' && (
        <ConfirmDeleteDialog
          title="Excluir corrida"
          message={`Excluir a corrida "${dialog.race.title}"? O banner também é apagado. Isso não pode ser desfeito.`}
          pending={remove.isPending}
          error={
            remove.error
              ? siteErrorMessage(
                  remove.error,
                  'Não foi possível excluir a corrida. Tente novamente.',
                ).message
              : null
          }
          onConfirm={() =>
            remove.mutate(
              { path: { id: dialog.race.id } },
              {
                onSuccess: () => {
                  void invalidate();
                  setSaved(true);
                  closeDialog();
                },
              },
            )
          }
          onClose={closeDialog}
        />
      )}
    </div>
  );
}
