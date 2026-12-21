import {
  patchApiSiteRacesByIdMutation,
  postApiSiteRacesMutation,
  type SiteRace,
} from '@escolinha/api-client';
import { SITE_CIRCUIT_YEAR_MAX, SITE_CIRCUIT_YEAR_MIN, SITE_LIMITS } from '@escolinha/shared';
import { useMutation } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { DateField } from '@/components/ui/date-field';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { DialogActions, FormError } from '@/features/groups/ui-parts';
import { siteErrorMessage } from './labels';
import { SiteImageField, useSiteImageUpload, type SiteImage } from './site-image-field';
import { FieldError } from './site-parts';
import { useInvalidateSite } from './use-invalidate-site';

type Problems = Partial<Record<'title' | 'raceDate' | 'city' | 'year', string>>;

const clean = (value: string) => {
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
};

/** Create (`race` absent) or edit a race, with every field of M9-D2 and the banner upload. */
export function RaceFormDialog({
  race,
  defaultYear,
  onSaved,
  onClose,
}: {
  race?: SiteRace;
  defaultYear: number;
  onSaved: () => void;
  onClose: () => void;
}) {
  const invalidate = useInvalidateSite();
  const create = useMutation(postApiSiteRacesMutation());
  const update = useMutation(patchApiSiteRacesByIdMutation());
  const saving = race ? update : create;

  const [year, setYear] = useState(String(race?.circuitYear ?? defaultYear));
  const [title, setTitle] = useState(race?.title ?? '');
  const [raceDate, setRaceDate] = useState(race?.raceDate ?? '');
  const [city, setCity] = useState(race?.city ?? '');
  const [place, setPlace] = useState(race?.place ?? '');
  const [registrationUrl, setRegistrationUrl] = useState(race?.registrationUrl ?? '');
  const [note, setNote] = useState(race?.note ?? '');
  const [banner, setBanner] = useState<SiteImage | null>(
    race?.imageFileId && race.imageUrl ? { fileId: race.imageFileId, url: race.imageUrl } : null,
  );
  const [problems, setProblems] = useState<Problems>({});
  const upload = useSiteImageUpload('race', setBanner);

  function submit(event: FormEvent) {
    event.preventDefault();
    const found: Problems = {};
    if (title.trim() === '') found.title = 'Informe o título da corrida.';
    if (raceDate === '') found.raceDate = 'Informe a data da corrida.';
    if (city.trim() === '') found.city = 'Informe a cidade.';
    const yearNumber = Number(year);
    if (
      !Number.isInteger(yearNumber) ||
      yearNumber < SITE_CIRCUIT_YEAR_MIN ||
      yearNumber > SITE_CIRCUIT_YEAR_MAX
    ) {
      found.year = 'Informe um ano válido.';
    }
    setProblems(found);
    if (Object.keys(found).length > 0) return;

    saving.reset();
    const done = {
      onSuccess: () => {
        void invalidate();
        onSaved();
        onClose();
      },
    };
    if (!race) {
      create.mutate(
        {
          body: {
            circuitYear: yearNumber,
            title: title.trim(),
            raceDate,
            city: city.trim(),
            ...(clean(place) && { place: clean(place) }),
            ...(banner && { imageFileId: banner.fileId }),
            ...(clean(registrationUrl) && { registrationUrl: clean(registrationUrl) }),
            ...(clean(note) && { note: clean(note) }),
          },
        },
        done,
      );
      return;
    }
    const body: Record<string, string | number | null> = {};
    if (yearNumber !== race.circuitYear) body.circuitYear = yearNumber;
    if (title.trim() !== race.title) body.title = title.trim();
    if (raceDate !== race.raceDate) body.raceDate = raceDate;
    if (city.trim() !== race.city) body.city = city.trim();
    if (clean(place) !== race.place) body.place = clean(place);
    if (banner?.fileId !== race.imageFileId) body.imageFileId = banner?.fileId ?? null;
    if (clean(registrationUrl) !== race.registrationUrl)
      body.registrationUrl = clean(registrationUrl);
    if (clean(note) !== race.note) body.note = clean(note);
    if (Object.keys(body).length === 0) {
      onClose();
      return;
    }
    update.mutate({ path: { id: race.id }, body }, done);
  }

  const failure = saving.error
    ? siteErrorMessage(saving.error, 'Não foi possível salvar a corrida. Tente novamente.')
    : null;
  const linkError = failure?.field === 'link' ? failure.message : null;
  const imageError = upload.error ?? (failure?.field === 'image' ? failure.message : null);

  function field(id: string, problem: string | undefined) {
    return problem
      ? ({ 'aria-invalid': true, 'aria-describedby': `${id}-error` } as const)
      : ({} as const);
  }

  return (
    <Dialog title={race ? 'Editar corrida' : 'Nova corrida'} onClose={onClose}>
      <form onSubmit={submit} noValidate className="flex flex-col gap-4">
        {failure?.field === 'form' && <FormError>{failure.message}</FormError>}

        <div className="flex flex-col gap-1">
          <Label htmlFor="race-year">Ano do circuito</Label>
          <Input
            id="race-year"
            type="number"
            inputMode="numeric"
            value={year}
            onChange={(event) => setYear(event.target.value)}
            {...field('race-year', problems.year)}
          />
          {problems.year && <FieldError id="race-year-error">{problems.year}</FieldError>}
        </div>

        <div className="flex flex-col gap-1">
          <Label htmlFor="race-title">Título</Label>
          <Input
            id="race-title"
            autoComplete="off"
            maxLength={SITE_LIMITS.raceTitle}
            placeholder="Ex.: 1ª Etapa"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            {...field('race-title', problems.title)}
          />
          {problems.title && <FieldError id="race-title-error">{problems.title}</FieldError>}
        </div>

        <div className="flex flex-col gap-1">
          <Label htmlFor="race-date">Data da corrida</Label>
          <DateField
            id="race-date"
            value={raceDate}
            onChange={(event) => setRaceDate(event.target.value)}
            {...field('race-date', problems.raceDate)}
          />
          {problems.raceDate && <FieldError id="race-date-error">{problems.raceDate}</FieldError>}
        </div>

        <div className="flex flex-col gap-1">
          <Label htmlFor="race-city">Cidade</Label>
          <Input
            id="race-city"
            autoComplete="off"
            maxLength={SITE_LIMITS.raceCity}
            value={city}
            onChange={(event) => setCity(event.target.value)}
            {...field('race-city', problems.city)}
          />
          {problems.city && <FieldError id="race-city-error">{problems.city}</FieldError>}
        </div>

        <div className="flex flex-col gap-1">
          <Label htmlFor="race-place">Local (opcional)</Label>
          <Input
            id="race-place"
            autoComplete="off"
            maxLength={SITE_LIMITS.racePlace}
            placeholder="Ex.: Parque Municipal"
            value={place}
            onChange={(event) => setPlace(event.target.value)}
          />
        </div>

        <div className="flex flex-col gap-1">
          <Label htmlFor="race-link">Link de inscrição (opcional)</Label>
          <Input
            id="race-link"
            type="url"
            inputMode="url"
            autoComplete="off"
            placeholder="https://"
            value={registrationUrl}
            onChange={(event) => setRegistrationUrl(event.target.value)}
            {...(linkError && { 'aria-invalid': true, 'aria-describedby': 'race-link-error' })}
          />
          {linkError && <FieldError id="race-link-error">{linkError}</FieldError>}
        </div>

        <div className="flex flex-col gap-1">
          <Label htmlFor="race-note">Observação (opcional)</Label>
          <Input
            id="race-note"
            autoComplete="off"
            maxLength={SITE_LIMITS.raceNote}
            placeholder="Ex.: Lote 1 até 20/03"
            value={note}
            onChange={(event) => setNote(event.target.value)}
          />
        </div>

        <SiteImageField
          name="Banner"
          pickLabel="Escolher banner"
          changeLabel="Trocar banner"
          previewAlt="Pré-visualização do banner"
          hint="JPEG, PNG ou WebP, até 5 MB. O banner aparece no cartão da corrida no site."
          image={banner}
          pending={upload.pending}
          error={imageError}
          onChoose={upload.upload}
        />

        <DialogActions
          submitLabel="Salvar"
          pendingLabel="Salvando…"
          pending={saving.isPending}
          disabled={upload.pending}
          onCancel={onClose}
        />
      </form>
    </Dialog>
  );
}
