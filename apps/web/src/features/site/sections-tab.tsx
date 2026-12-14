import {
  getApiSiteSettingsOptions,
  getApiSiteSettingsQueryKey,
  patchApiSiteSettingsMutation,
  type SiteSettings,
} from '@escolinha/api-client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useId, useMemo, useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Badge, FormError, LoadingNote, RetryNote, StatusNote } from '@/features/groups/ui-parts';
import { cn } from '@/lib/utils';
import {
  ALWAYS_VISIBLE_SECTIONS,
  SAVED_MESSAGE,
  SECTIONS_LOAD_ERROR,
  SECTIONS_SAVE_ERROR,
  SITE_TOGGLE_SECTIONS,
  siteErrorMessage,
  type SiteToggleSectionKey,
} from './labels';
import { UnsavedChangesDialog, useUnsavedChangesGuard } from './unsaved-changes';
import { useInvalidateSite } from './use-invalidate-site';

type SectionFlags = Record<SiteToggleSectionKey, boolean>;

function flagsOfSettings(settings: SiteSettings): SectionFlags {
  return {
    showRaces: settings.showRaces,
    showAbout: settings.showAbout,
    showPartners: settings.showPartners,
    showNews: settings.showNews,
    showEvents: settings.showEvents,
  };
}

function AlwaysVisibleRow({ label, description }: { label: string; description: string }) {
  return (
    <li className="flex min-h-11 flex-col gap-2 rounded-lg border border-border bg-muted/40 p-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex min-w-0 flex-col gap-0.5">
        <span className="font-medium text-foreground">{label}</span>
        <span className="text-sm text-muted-foreground">{description}</span>
      </div>
      <div className="self-start sm:self-center">
        <Badge tone="neutral">Sempre visível</Badge>
      </div>
    </li>
  );
}

function SectionsForm({ settings }: { settings: SiteSettings }) {
  const id = useId();
  const queryClient = useQueryClient();
  const invalidate = useInvalidateSite();

  const [baseline, setBaseline] = useState<SectionFlags>(() => flagsOfSettings(settings));
  const [flags, setFlags] = useState<SectionFlags>(baseline);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = useMutation(patchApiSiteSettingsMutation());

  const isDirty = useMemo(
    () => SITE_TOGGLE_SECTIONS.some(({ key }) => flags[key] !== baseline[key]),
    [baseline, flags],
  );
  const blocker = useUnsavedChangesGuard(isDirty);

  function toggle(key: SiteToggleSectionKey, checked: boolean) {
    setSaved(false);
    setError(null);
    setFlags((current) => ({ ...current, [key]: checked }));
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    setSaved(false);
    setError(null);
    save.reset();
    save.mutate(
      { body: flags },
      {
        onSuccess: (updated) => {
          const synced = flagsOfSettings(updated);
          setBaseline(synced);
          setFlags(synced);
          setSaved(true);
          queryClient.setQueryData(getApiSiteSettingsQueryKey(), updated);
          void invalidate();
        },
        onError: (failure) => {
          setError(siteErrorMessage(failure, SECTIONS_SAVE_ERROR).message);
        },
      },
    );
  }

  return (
    <>
      <form noValidate onSubmit={submit} className="flex flex-col gap-6 py-4">
        <ul className="flex flex-col gap-3">
          <AlwaysVisibleRow
            label={ALWAYS_VISIBLE_SECTIONS.hero.label}
            description={ALWAYS_VISIBLE_SECTIONS.hero.description}
          />

          {SITE_TOGGLE_SECTIONS.map(({ key, label, description }) => {
            const switchId = `${id}-${key}`;
            const labelId = `${switchId}-label`;
            const descId = `${switchId}-desc`;
            const checked = flags[key];
            return (
              <li key={key} className="rounded-lg border border-border p-4">
                <label
                  htmlFor={switchId}
                  className="flex min-h-11 cursor-pointer items-center justify-between gap-4"
                >
                  <span className="flex min-w-0 flex-col gap-0.5">
                    <span id={labelId} className="font-medium text-foreground">
                      {label}
                    </span>
                    <span id={descId} className="text-sm text-muted-foreground">
                      {description}
                    </span>
                  </span>
                  <span className="relative inline-flex shrink-0 items-center">
                    <input
                      id={switchId}
                      type="checkbox"
                      role="switch"
                      checked={checked}
                      disabled={save.isPending}
                      aria-labelledby={labelId}
                      aria-describedby={descId}
                      onChange={(event) => toggle(key, event.currentTarget.checked)}
                      className="peer sr-only"
                    />
                    <span
                      aria-hidden="true"
                      className={cn(
                        'inline-flex h-6 w-11 items-center rounded-full border border-border bg-muted p-0.5 transition-colors',
                        'peer-checked:border-primary peer-checked:bg-primary',
                        'peer-disabled:cursor-not-allowed peer-disabled:opacity-50',
                        'peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-ring',
                      )}
                    >
                      <span
                        className={cn(
                          'size-4 rounded-full bg-background transition-transform',
                          checked && 'translate-x-5',
                        )}
                      />
                    </span>
                  </span>
                </label>
              </li>
            );
          })}

          <AlwaysVisibleRow
            label={ALWAYS_VISIBLE_SECTIONS.where.label}
            description={ALWAYS_VISIBLE_SECTIONS.where.description}
          />
        </ul>

        {error && <FormError>{error}</FormError>}
        {saved && <StatusNote>{SAVED_MESSAGE}</StatusNote>}

        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <Button type="submit" disabled={save.isPending} className="w-full sm:w-auto">
            {save.isPending ? 'Salvando…' : 'Salvar'}
          </Button>
        </div>
      </form>

      <UnsavedChangesDialog blocker={blocker} />
    </>
  );
}

/** "Seções" tab (M9-D5): turn each optional section of the public site on or off. */
export function SectionsTab() {
  const settings = useQuery({ ...getApiSiteSettingsOptions(), retry: false });

  if (settings.isPending) return <LoadingNote />;
  if (settings.isError) {
    return <RetryNote message={SECTIONS_LOAD_ERROR} onRetry={() => void settings.refetch()} />;
  }

  return <SectionsForm settings={settings.data} />;
}
