import {
  deleteApiSiteRacesByIdMutation,
  getApiSiteRacesOptions,
  patchApiSiteSettingsMutation,
  type SiteRace,
} from '@escolinha/api-client';
import { useMutation, useQuery, keepPreviousData } from '@tanstack/react-query';
import { CalendarDays, CalendarX, Copy, Pencil, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { Label } from '@/components/ui/label';
import { PageActions, PageToolbar } from '@/components/ui/page';
import { Select } from '@/components/ui/select';
import { toast } from '@/components/ui/sonner';
import { formatDay } from '@/lib/format-day';
import { Badge, LoadingNote, RetryNote } from '@/features/groups/ui-parts';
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

  const races = useQuery({
    ...getApiSiteRacesOptions(selectedYear === null ? {} : { query: { year: selectedYear } }),
    retry: false,
    placeholderData: keepPreviousData,
  });
  const useYear = useMutation({
    ...patchApiSiteSettingsMutation(),
    onError: (error) =>
      toast.error(
        siteErrorMessage(error, 'Não foi possível trocar o ano do site. Tente novamente.').message,
      ),
  });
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

  return (
    <>
      <PageToolbar>
        <div className="flex flex-col gap-1">
          <Label htmlFor="site-year">Ano do circuito</Label>
          <Select
            id="site-year"
            value={year}
            onChange={(event) => {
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
          <p className="flex min-h-11 items-center gap-2 text-sm font-medium md:min-h-control">
            <CalendarDays aria-hidden className="size-4" />
            Este é o ano mostrado no site.
          </p>
        ) : (
          <Button
            type="button"
            variant="secondary"
            disabled={useYear.isPending || switching}
            onClick={() => {
              useYear.reset();
              useYear.mutate(
                { body: { activeCircuitYear: year } },
                {
                  onSuccess: () => {
                    void invalidate();
                    toast.success(SAVED_MESSAGE);
                  },
                },
              );
            }}
          >
            {useYear.isPending ? 'Salvando…' : 'Usar este ano no site'}
          </Button>
        )}
      </PageToolbar>
      <PageActions>
        <Button
          type="button"
          onClick={() => {
            setDialog({ kind: 'form' });
          }}
        >
          <Plus aria-hidden className="size-4" />
          Nova corrida
        </Button>
      </PageActions>

      {switching ? (
        <LoadingNote />
      ) : data.items.length === 0 ? (
        <EmptyState
          icon={CalendarX}
          title="Nenhuma corrida neste ano."
          description="Use “Nova corrida” para cadastrar a primeira. As corridas aparecem no calendário do site."
        />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
          {data.items.map((race) => (
            <RaceCard
              key={race.id}
              race={race}
              onEdit={() => {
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
          onSaved={() => toast.success(SAVED_MESSAGE)}
          onClose={closeDialog}
        />
      )}
      {dialog?.kind === 'copy' && (
        <CopyRacesDialog
          fromYear={year - 1}
          toYear={year}
          onSaved={() => toast.success(SAVED_MESSAGE)}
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
                  toast.success(SAVED_MESSAGE);
                  closeDialog();
                },
              },
            )
          }
          onClose={closeDialog}
        />
      )}
    </>
  );
}
