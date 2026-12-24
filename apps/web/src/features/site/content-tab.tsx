import {
  getApiPublicSiteOptions,
  getApiSiteSettingsOptions,
  getApiSiteSettingsQueryKey,
  patchApiSiteSettingsMutation,
  type GetApiPublicSiteResponse,
  type SiteSettings,
} from '@escolinha/api-client';
import { isSiteHttpsUrl, SITE_LIMITS, SITE_URL_MESSAGE } from '@escolinha/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { useId, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { MarkdownView } from '@/components/markdown-view';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { formWidth, PageColumns } from '@/components/ui/page';
import { cn } from '@/lib/utils';
import { toast } from '@/components/ui/sonner';
import { LoadingNote, RetryNote } from '@/features/groups/ui-parts';
import {
  CONTENT_LOAD_ERROR,
  CONTENT_SAVE_ERROR,
  FOUNDATION_LOAD_ERROR,
  MARKDOWN_HELP,
  PREVIEW_EMPTY_HINT,
  SAMPLE_CONTENT_NOTICE,
  SAVED_MESSAGE,
  siteErrorMessage,
} from './labels';
import { SiteImageField, useSiteImageUpload, type SiteImage } from './site-image-field';
import { FieldError } from './site-parts';
import { UnsavedChangesDialog, useUnsavedChangesGuard } from './unsaved-changes';
import { useInvalidateSite } from './use-invalidate-site';

const TEXTAREA_CLASS =
  'min-h-36 w-full rounded-md border border-border bg-background px-3 py-2 text-base focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring';

const WHATSAPP_PATTERN = /^\d{10,15}$/;

interface NumberDraft {
  localId: string;
  value: string;
  label: string;
}

interface ContentValues {
  heroHeadline: string;
  heroSubline: string;
  heroImage: SiteImage | null;
  aboutText: string;
  aboutImage: SiteImage | null;
  aboutNumbers: NumberDraft[];
  instagramUrl: string;
  whatsapp: string;
  openingHours: string;
  directionsNote: string;
  mapUrl: string;
}

type FieldProblems = Partial<
  Record<
    | 'heroHeadline'
    | 'heroSubline'
    | 'aboutText'
    | 'instagramUrl'
    | 'whatsapp'
    | 'openingHours'
    | 'directionsNote'
    | 'mapUrl'
    | 'aboutNumbers'
    | 'form',
    string
  >
> & {
  numberRows?: Record<string, { value?: string; label?: string }>;
};

const clean = (value: string) => {
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
};

function valuesOfSettings(settings: SiteSettings, nextId: () => string): ContentValues {
  return {
    heroHeadline: settings.heroHeadline ?? '',
    heroSubline: settings.heroSubline ?? '',
    heroImage:
      settings.heroImageFileId && settings.heroImageUrl
        ? { fileId: settings.heroImageFileId, url: settings.heroImageUrl }
        : null,
    aboutText: settings.aboutText ?? '',
    aboutImage:
      settings.aboutImageFileId && settings.aboutImageUrl
        ? { fileId: settings.aboutImageFileId, url: settings.aboutImageUrl }
        : null,
    aboutNumbers: settings.aboutNumbers.map((entry) => ({
      localId: nextId(),
      value: entry.value,
      label: entry.label,
    })),
    instagramUrl: settings.instagramUrl ?? '',
    whatsapp: settings.whatsapp ?? '',
    openingHours: settings.openingHours ?? '',
    directionsNote: settings.directionsNote ?? '',
    mapUrl: settings.mapUrl ?? '',
  };
}

function comparableSnapshot(values: ContentValues) {
  return JSON.stringify({
    heroHeadline: values.heroHeadline,
    heroSubline: values.heroSubline,
    heroImageFileId: values.heroImage?.fileId ?? null,
    aboutText: values.aboutText,
    aboutImageFileId: values.aboutImage?.fileId ?? null,
    aboutNumbers: values.aboutNumbers.map(({ value, label }) => ({ value, label })),
    instagramUrl: values.instagramUrl,
    whatsapp: values.whatsapp,
    openingHours: values.openingHours,
    directionsNote: values.directionsNote,
    mapUrl: values.mapUrl,
  });
}

function validateContent(values: ContentValues): FieldProblems {
  const problems: FieldProblems = {};
  if (values.heroHeadline.trim().length > SITE_LIMITS.heroHeadline) {
    problems.heroHeadline = `Use no máximo ${SITE_LIMITS.heroHeadline} caracteres.`;
  }
  if (values.heroSubline.trim().length > SITE_LIMITS.heroSubline) {
    problems.heroSubline = `Use no máximo ${SITE_LIMITS.heroSubline} caracteres.`;
  }
  if (values.aboutText.trim().length > SITE_LIMITS.aboutText) {
    problems.aboutText = `Use no máximo ${SITE_LIMITS.aboutText} caracteres.`;
  }
  if (values.aboutNumbers.length > SITE_LIMITS.aboutNumbers) {
    problems.aboutNumbers = `Use no máximo ${SITE_LIMITS.aboutNumbers} números.`;
  }

  const numberRows: Record<string, { value?: string; label?: string }> = {};
  for (const row of values.aboutNumbers) {
    const rowErr: { value?: string; label?: string } = {};
    const trimmedValue = row.value.trim();
    const trimmedLabel = row.label.trim();
    if (trimmedValue === '') rowErr.value = 'Informe o valor.';
    else if (trimmedValue.length > SITE_LIMITS.aboutNumberValue) {
      rowErr.value = `Use no máximo ${SITE_LIMITS.aboutNumberValue} caracteres.`;
    }
    if (trimmedLabel === '') rowErr.label = 'Informe a descrição.';
    else if (trimmedLabel.length > SITE_LIMITS.aboutNumberLabel) {
      rowErr.label = `Use no máximo ${SITE_LIMITS.aboutNumberLabel} caracteres.`;
    }
    if (rowErr.value || rowErr.label) numberRows[row.localId] = rowErr;
  }
  if (Object.keys(numberRows).length > 0) problems.numberRows = numberRows;

  const instagram = values.instagramUrl.trim();
  if (instagram !== '' && !isSiteHttpsUrl(instagram)) {
    problems.instagramUrl = SITE_URL_MESSAGE;
  }
  const whatsapp = values.whatsapp.trim();
  if (whatsapp !== '' && !WHATSAPP_PATTERN.test(whatsapp)) {
    problems.whatsapp = 'Use só números, com DDD.';
  }
  if (values.openingHours.trim().length > SITE_LIMITS.openingHours) {
    problems.openingHours = `Use no máximo ${SITE_LIMITS.openingHours} caracteres.`;
  }
  if (values.directionsNote.trim().length > SITE_LIMITS.directionsNote) {
    problems.directionsNote = `Use no máximo ${SITE_LIMITS.directionsNote} caracteres.`;
  }
  const mapUrl = values.mapUrl.trim();
  if (mapUrl !== '' && !isSiteHttpsUrl(mapUrl)) {
    problems.mapUrl = SITE_URL_MESSAGE;
  }

  return problems;
}

function LengthCounter({ value, max }: { value: string; max: number }) {
  return (
    <span className="text-xs text-muted-foreground tabular-nums">
      {value.length} / {max}
    </span>
  );
}

function FoundationReadOnly({
  foundation,
  loading,
  error,
}: {
  foundation: GetApiPublicSiteResponse['foundation'] | undefined;
  loading: boolean;
  error: boolean;
}) {
  const headingId = useId();
  const display = (value: string | null | undefined) =>
    value && value.trim() !== '' ? value : 'Não informado';

  return (
    <section
      aria-labelledby={headingId}
      className="flex min-w-0 flex-col gap-3 rounded-lg border border-border bg-muted/40 p-4"
    >
      <div className="flex flex-col gap-1">
        <h2 id={headingId} className="text-lg font-semibold">
          Dados da fundação
        </h2>
        <p className="text-sm text-muted-foreground">
          Nome, endereço, telefone e e-mail aparecem no site a partir das configurações da fundação.
        </p>
      </div>

      {loading ? (
        <LoadingNote />
      ) : error || !foundation ? (
        <p className="text-sm text-muted-foreground">{FOUNDATION_LOAD_ERROR}</p>
      ) : (
        <dl className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
          <div>
            <dt className="font-medium text-muted-foreground">Nome</dt>
            <dd className="[overflow-wrap:anywhere]">{display(foundation.name)}</dd>
          </div>
          <div>
            <dt className="font-medium text-muted-foreground">Endereço</dt>
            <dd className="[overflow-wrap:anywhere]">{display(foundation.address)}</dd>
          </div>
          <div>
            <dt className="font-medium text-muted-foreground">Telefone</dt>
            <dd className="[overflow-wrap:anywhere]">{display(foundation.phone)}</dd>
          </div>
          <div>
            <dt className="font-medium text-muted-foreground">E-mail</dt>
            <dd className="[overflow-wrap:anywhere]">{display(foundation.email)}</dd>
          </div>
        </dl>
      )}

      <Link
        to="/configuracoes/fundacao"
        className="inline-flex min-h-11 items-center self-start text-sm font-medium text-primary underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      >
        Ir para Configurações
      </Link>
    </section>
  );
}

function ContentForm({
  settings,
  foundation,
  foundationLoading,
  foundationError,
}: {
  settings: SiteSettings;
  foundation: GetApiPublicSiteResponse['foundation'] | undefined;
  foundationLoading: boolean;
  foundationError: boolean;
}) {
  const id = useId();
  const queryClient = useQueryClient();
  const invalidate = useInvalidateSite();
  const nextRowIdRef = useRef(1);
  const nextRowId = () => `num-${nextRowIdRef.current++}`;

  const [baseline, setBaseline] = useState<ContentValues>(() =>
    valuesOfSettings(settings, nextRowId),
  );
  const [values, setValues] = useState<ContentValues>(baseline);
  const [sampleContent, setSampleContent] = useState(settings.sampleContent);
  const [problems, setProblems] = useState<FieldProblems>({});

  const save = useMutation(patchApiSiteSettingsMutation());

  const heroUpload = useSiteImageUpload('hero', (image) => {
    setValues((current) => ({ ...current, heroImage: image }));
  });
  const aboutUpload = useSiteImageUpload('about', (image) => {
    setValues((current) => ({ ...current, aboutImage: image }));
  });

  const isDirty = useMemo(
    () => comparableSnapshot(baseline) !== comparableSnapshot(values),
    [baseline, values],
  );
  const blocker = useUnsavedChangesGuard(isDirty);

  function updateField<K extends keyof ContentValues>(key: K, value: ContentValues[K]) {
    setValues((current) => ({ ...current, [key]: value }));
    if (key in problems) {
      setProblems((current) => ({ ...current, [key]: undefined, form: undefined }));
    }
  }

  function addNumber() {
    if (values.aboutNumbers.length >= SITE_LIMITS.aboutNumbers) return;
    setValues((current) => ({
      ...current,
      aboutNumbers: [...current.aboutNumbers, { localId: nextRowId(), value: '', label: '' }],
    }));
    if (problems.aboutNumbers) {
      setProblems((current) => ({ ...current, aboutNumbers: undefined }));
    }
  }

  function updateNumber(localId: string, field: 'value' | 'label', next: string) {
    setValues((current) => ({
      ...current,
      aboutNumbers: current.aboutNumbers.map((row) =>
        row.localId === localId ? { ...row, [field]: next } : row,
      ),
    }));
    if (problems.numberRows?.[localId]?.[field]) {
      setProblems((current) => {
        const nextRows = { ...current.numberRows };
        const rowErr = { ...nextRows[localId], [field]: undefined };
        if (!rowErr.value && !rowErr.label) delete nextRows[localId];
        else nextRows[localId] = rowErr;
        return { ...current, numberRows: Object.keys(nextRows).length > 0 ? nextRows : undefined };
      });
    }
  }

  function removeNumber(localId: string) {
    setValues((current) => ({
      ...current,
      aboutNumbers: current.aboutNumbers.filter((row) => row.localId !== localId),
    }));
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    const found = validateContent(values);
    setProblems(found);
    if (Object.keys(found).length > 0) return;

    save.reset();
    save.mutate(
      {
        body: {
          heroHeadline: clean(values.heroHeadline),
          heroSubline: clean(values.heroSubline),
          heroImageFileId: values.heroImage?.fileId ?? null,
          aboutText: clean(values.aboutText),
          aboutImageFileId: values.aboutImage?.fileId ?? null,
          aboutNumbers: values.aboutNumbers.map((row) => ({
            value: row.value.trim(),
            label: row.label.trim(),
          })),
          instagramUrl: clean(values.instagramUrl),
          whatsapp: clean(values.whatsapp),
          openingHours: clean(values.openingHours),
          directionsNote: clean(values.directionsNote),
          mapUrl: clean(values.mapUrl),
        },
      },
      {
        onSuccess: (updated) => {
          const synced = valuesOfSettings(updated, nextRowId);
          setBaseline(synced);
          setValues(synced);
          setSampleContent(updated.sampleContent);
          setProblems({});
          toast.success(SAVED_MESSAGE);
          queryClient.setQueryData(getApiSiteSettingsQueryKey(), updated);
          void invalidate();
        },
        onError: (failure) => {
          const mapped = siteErrorMessage(failure, CONTENT_SAVE_ERROR);
          if (mapped.field === 'link') {
            if (values.instagramUrl.trim() !== '') {
              setProblems({ instagramUrl: mapped.message });
            } else if (values.mapUrl.trim() !== '') {
              setProblems({ mapUrl: mapped.message });
            } else {
              toast.error(mapped.message);
            }
          } else {
            toast.error(mapped.message);
          }
        },
      },
    );
  }

  const busy = save.isPending || heroUpload.pending || aboutUpload.pending;
  const aboutHelpId = `${id}-about-help`;
  const previewHeadingId = `${id}-preview-heading`;
  const whatsappHelpId = `${id}-whatsapp-help`;

  return (
    <>
      <form noValidate onSubmit={submit} className={cn('flex flex-col gap-6', formWidth)}>
        {sampleContent && (
          <p
            role="status"
            className="rounded-md border border-border bg-muted p-3 text-sm font-medium text-foreground"
          >
            {SAMPLE_CONTENT_NOTICE}
          </p>
        )}

        <PageColumns>
          <div className="flex min-w-0 flex-col gap-6">
            <fieldset className="flex min-w-0 flex-col gap-4 rounded-lg border border-border p-4">
              <legend className="px-1 text-lg font-semibold">Topo</legend>

              <div className="flex min-w-0 flex-col gap-1">
                <div className="flex items-center justify-between gap-2">
                  <Label htmlFor={`${id}-headline`}>Título principal</Label>
                  <LengthCounter value={values.heroHeadline} max={SITE_LIMITS.heroHeadline} />
                </div>
                <Input
                  id={`${id}-headline`}
                  autoComplete="off"
                  maxLength={SITE_LIMITS.heroHeadline}
                  value={values.heroHeadline}
                  disabled={save.isPending}
                  aria-invalid={problems.heroHeadline ? true : undefined}
                  aria-describedby={problems.heroHeadline ? `${id}-headline-error` : undefined}
                  onChange={(event) => updateField('heroHeadline', event.target.value)}
                />
                {problems.heroHeadline && (
                  <FieldError id={`${id}-headline-error`}>{problems.heroHeadline}</FieldError>
                )}
              </div>

              <div className="flex min-w-0 flex-col gap-1">
                <div className="flex items-center justify-between gap-2">
                  <Label htmlFor={`${id}-subline`}>Subtítulo</Label>
                  <LengthCounter value={values.heroSubline} max={SITE_LIMITS.heroSubline} />
                </div>
                <Input
                  id={`${id}-subline`}
                  autoComplete="off"
                  maxLength={SITE_LIMITS.heroSubline}
                  value={values.heroSubline}
                  disabled={save.isPending}
                  aria-invalid={problems.heroSubline ? true : undefined}
                  aria-describedby={problems.heroSubline ? `${id}-subline-error` : undefined}
                  onChange={(event) => updateField('heroSubline', event.target.value)}
                />
                {problems.heroSubline && (
                  <FieldError id={`${id}-subline-error`}>{problems.heroSubline}</FieldError>
                )}
              </div>

              <SiteImageField
                name="Foto principal"
                pickLabel="Escolher foto"
                changeLabel="Trocar foto"
                previewAlt="Pré-visualização da foto principal"
                hint="JPEG, PNG ou WebP, até 5 MB. Aparece no topo do site."
                image={values.heroImage}
                pending={heroUpload.pending}
                error={heroUpload.error}
                onChoose={heroUpload.upload}
              />
            </fieldset>

            <fieldset className="flex min-w-0 flex-col gap-4 rounded-lg border border-border p-4">
              <legend className="px-1 text-lg font-semibold">Quem somos</legend>

              <div className="flex min-w-0 flex-col gap-1">
                <div className="flex items-center justify-between gap-2">
                  <Label htmlFor={`${id}-about-text`}>Texto de Quem somos</Label>
                  <LengthCounter value={values.aboutText} max={SITE_LIMITS.aboutText} />
                </div>
                <textarea
                  id={`${id}-about-text`}
                  maxLength={SITE_LIMITS.aboutText}
                  value={values.aboutText}
                  disabled={save.isPending}
                  aria-invalid={problems.aboutText ? true : undefined}
                  aria-describedby={
                    problems.aboutText ? `${aboutHelpId} ${id}-about-text-error` : aboutHelpId
                  }
                  className={TEXTAREA_CLASS}
                  onChange={(event) => updateField('aboutText', event.target.value)}
                />
                <p id={aboutHelpId} className="text-sm text-muted-foreground">
                  {MARKDOWN_HELP}
                </p>
                {problems.aboutText && (
                  <FieldError id={`${id}-about-text-error`}>{problems.aboutText}</FieldError>
                )}
              </div>

              <section
                aria-labelledby={previewHeadingId}
                className="flex min-w-0 flex-col gap-2 rounded-md border border-border bg-muted/40 p-3"
              >
                <h2 id={previewHeadingId} className="text-sm font-semibold text-foreground">
                  Pré-visualização
                </h2>
                {values.aboutText.trim().length > 0 ? (
                  <MarkdownView text={values.aboutText} />
                ) : (
                  <p className="text-sm text-muted-foreground">{PREVIEW_EMPTY_HINT}</p>
                )}
              </section>

              <SiteImageField
                name="Foto de Quem somos"
                pickLabel="Escolher foto"
                changeLabel="Trocar foto"
                previewAlt="Pré-visualização da foto de Quem somos"
                hint="JPEG, PNG ou WebP, até 5 MB. Aparece ao lado do texto de Quem somos."
                image={values.aboutImage}
                pending={aboutUpload.pending}
                error={aboutUpload.error}
                onChoose={aboutUpload.upload}
              />

              <div className="flex min-w-0 flex-col gap-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-sm font-medium">
                    Números ({values.aboutNumbers.length} / {SITE_LIMITS.aboutNumbers})
                  </span>
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={
                      save.isPending || values.aboutNumbers.length >= SITE_LIMITS.aboutNumbers
                    }
                    onClick={addNumber}
                  >
                    <Plus aria-hidden className="size-4" />
                    Adicionar número
                  </Button>
                </div>

                {problems.aboutNumbers && (
                  <FieldError id={`${id}-numbers-error`}>{problems.aboutNumbers}</FieldError>
                )}

                {values.aboutNumbers.length === 0 ? (
                  <p className="text-sm text-muted-foreground">Nenhum número cadastrado.</p>
                ) : (
                  <ul className="flex flex-col gap-3">
                    {values.aboutNumbers.map((row, index) => {
                      const rowNum = index + 1;
                      const rowErr = problems.numberRows?.[row.localId];
                      const valId = `${id}-num-val-${row.localId}`;
                      const labelId = `${id}-num-label-${row.localId}`;
                      return (
                        <li
                          key={row.localId}
                          className="flex flex-col gap-3 rounded-md border border-border p-3 sm:flex-row sm:items-start"
                        >
                          <div className="flex min-w-0 flex-col gap-1 sm:w-40">
                            <div className="flex items-center justify-between gap-2">
                              <Label htmlFor={valId}>Valor do número {rowNum}</Label>
                              <LengthCounter value={row.value} max={SITE_LIMITS.aboutNumberValue} />
                            </div>
                            <Input
                              id={valId}
                              autoComplete="off"
                              maxLength={SITE_LIMITS.aboutNumberValue}
                              placeholder="Ex.: 17"
                              value={row.value}
                              disabled={save.isPending}
                              aria-invalid={rowErr?.value ? true : undefined}
                              aria-describedby={rowErr?.value ? `${valId}-error` : undefined}
                              onChange={(event) =>
                                updateNumber(row.localId, 'value', event.target.value)
                              }
                            />
                            {rowErr?.value && (
                              <FieldError id={`${valId}-error`}>{rowErr.value}</FieldError>
                            )}
                          </div>

                          <div className="flex min-w-0 flex-1 flex-col gap-1">
                            <div className="flex items-center justify-between gap-2">
                              <Label htmlFor={labelId}>Descrição do número {rowNum}</Label>
                              <LengthCounter value={row.label} max={SITE_LIMITS.aboutNumberLabel} />
                            </div>
                            <Input
                              id={labelId}
                              autoComplete="off"
                              maxLength={SITE_LIMITS.aboutNumberLabel}
                              placeholder="Ex.: anos de atuação"
                              value={row.label}
                              disabled={save.isPending}
                              aria-invalid={rowErr?.label ? true : undefined}
                              aria-describedby={rowErr?.label ? `${labelId}-error` : undefined}
                              onChange={(event) =>
                                updateNumber(row.localId, 'label', event.target.value)
                              }
                            />
                            {rowErr?.label && (
                              <FieldError id={`${labelId}-error`}>{rowErr.label}</FieldError>
                            )}
                          </div>

                          <Button
                            type="button"
                            variant="secondary"
                            aria-label={`Remover número ${rowNum}`}
                            disabled={save.isPending}
                            className="self-start sm:mt-6"
                            onClick={() => removeNumber(row.localId)}
                          >
                            <Trash2 aria-hidden className="size-4" />
                            Remover
                          </Button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            </fieldset>
          </div>
          <div className="flex min-w-0 flex-col gap-6">
            <fieldset className="flex min-w-0 flex-col gap-4 rounded-lg border border-border p-4">
              <legend className="px-1 text-lg font-semibold">Onde estamos</legend>

              <div className="flex min-w-0 flex-col gap-1">
                <Label htmlFor={`${id}-instagram`}>Instagram</Label>
                <Input
                  id={`${id}-instagram`}
                  type="url"
                  inputMode="url"
                  autoComplete="off"
                  placeholder="https://www.instagram.com/escolinhajp/"
                  value={values.instagramUrl}
                  disabled={save.isPending}
                  aria-invalid={problems.instagramUrl ? true : undefined}
                  aria-describedby={problems.instagramUrl ? `${id}-instagram-error` : undefined}
                  onChange={(event) => updateField('instagramUrl', event.target.value)}
                />
                {problems.instagramUrl && (
                  <FieldError id={`${id}-instagram-error`}>{problems.instagramUrl}</FieldError>
                )}
              </div>

              <div className="flex min-w-0 flex-col gap-1">
                <Label htmlFor={`${id}-whatsapp`}>WhatsApp</Label>
                <Input
                  id={`${id}-whatsapp`}
                  type="tel"
                  inputMode="numeric"
                  autoComplete="off"
                  placeholder="5564999990000"
                  value={values.whatsapp}
                  disabled={save.isPending}
                  aria-invalid={problems.whatsapp ? true : undefined}
                  aria-describedby={
                    problems.whatsapp ? `${whatsappHelpId} ${id}-whatsapp-error` : whatsappHelpId
                  }
                  onChange={(event) => updateField('whatsapp', event.target.value)}
                />
                <p id={whatsappHelpId} className="text-sm text-muted-foreground">
                  Use só números, com DDD (e código do país se quiser).
                </p>
                {problems.whatsapp && (
                  <FieldError id={`${id}-whatsapp-error`}>{problems.whatsapp}</FieldError>
                )}
              </div>

              <div className="flex min-w-0 flex-col gap-1">
                <div className="flex items-center justify-between gap-2">
                  <Label htmlFor={`${id}-hours`}>Horário de atendimento</Label>
                  <LengthCounter value={values.openingHours} max={SITE_LIMITS.openingHours} />
                </div>
                <Input
                  id={`${id}-hours`}
                  autoComplete="off"
                  maxLength={SITE_LIMITS.openingHours}
                  placeholder="Ex.: Seg a Sex, 14h às 18h"
                  value={values.openingHours}
                  disabled={save.isPending}
                  aria-invalid={problems.openingHours ? true : undefined}
                  aria-describedby={problems.openingHours ? `${id}-hours-error` : undefined}
                  onChange={(event) => updateField('openingHours', event.target.value)}
                />
                {problems.openingHours && (
                  <FieldError id={`${id}-hours-error`}>{problems.openingHours}</FieldError>
                )}
              </div>

              <div className="flex min-w-0 flex-col gap-1">
                <div className="flex items-center justify-between gap-2">
                  <Label htmlFor={`${id}-directions`}>Como chegar</Label>
                  <LengthCounter value={values.directionsNote} max={SITE_LIMITS.directionsNote} />
                </div>
                <Input
                  id={`${id}-directions`}
                  autoComplete="off"
                  maxLength={SITE_LIMITS.directionsNote}
                  placeholder="Ex.: Entrada pelo portão principal"
                  value={values.directionsNote}
                  disabled={save.isPending}
                  aria-invalid={problems.directionsNote ? true : undefined}
                  aria-describedby={problems.directionsNote ? `${id}-directions-error` : undefined}
                  onChange={(event) => updateField('directionsNote', event.target.value)}
                />
                {problems.directionsNote && (
                  <FieldError id={`${id}-directions-error`}>{problems.directionsNote}</FieldError>
                )}
              </div>

              <div className="flex min-w-0 flex-col gap-1">
                <Label htmlFor={`${id}-map-url`}>Link do mapa</Label>
                <Input
                  id={`${id}-map-url`}
                  type="url"
                  inputMode="url"
                  autoComplete="off"
                  placeholder="https://maps.google.com/..."
                  value={values.mapUrl}
                  disabled={save.isPending}
                  aria-invalid={problems.mapUrl ? true : undefined}
                  aria-describedby={problems.mapUrl ? `${id}-map-url-error` : undefined}
                  onChange={(event) => updateField('mapUrl', event.target.value)}
                />
                {problems.mapUrl && (
                  <FieldError id={`${id}-map-url-error`}>{problems.mapUrl}</FieldError>
                )}
              </div>
            </fieldset>

            <FoundationReadOnly
              foundation={foundation}
              loading={foundationLoading}
              error={foundationError}
            />
          </div>
        </PageColumns>

        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <Button type="submit" disabled={busy} className="w-full sm:w-auto">
            {save.isPending ? 'Salvando…' : 'Salvar'}
          </Button>
        </div>
      </form>

      <UnsavedChangesDialog blocker={blocker} />
    </>
  );
}

/** "Textos e fotos" tab (M9-D4): hero, Quem somos, Onde estamos and read-only foundation data. */
export function ContentTab() {
  const settings = useQuery({ ...getApiSiteSettingsOptions(), retry: false });
  const publicSite = useQuery({ ...getApiPublicSiteOptions(), retry: false });

  if (settings.isPending) return <LoadingNote />;
  if (settings.isError) {
    return <RetryNote message={CONTENT_LOAD_ERROR} onRetry={() => void settings.refetch()} />;
  }

  return (
    <ContentForm
      settings={settings.data}
      foundation={publicSite.data?.foundation}
      foundationLoading={publicSite.isPending}
      foundationError={publicSite.isError}
    />
  );
}
