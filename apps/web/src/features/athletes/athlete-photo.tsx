import { client, putApiAthletesByIdPhoto } from '@escolinha/api-client';
import { useQueryClient } from '@tanstack/react-query';
import { Camera } from 'lucide-react';
import type { ChangeEvent, ReactNode } from 'react';
import { usePhotoVersion } from '@/components/photo/photo-version';
import { usePhotoUpload } from '@/components/photo/use-photo-upload';
import { Avatar } from '@/components/ui/avatar';
import { Tooltip } from '@/components/ui/tooltip';
import { setOwnPhoto } from '@/features/account/own-photo-state';
import { cn } from '@/lib/utils';

/** The photo route itself: same origin and session cookie, as the CSP's `img-src 'self'` asks. */
function useAthletePhotoUrl(athleteId: string): string {
  const version = usePhotoVersion();
  return client.buildUrl({
    url: '/api/athletes/{id}/photo',
    path: { id: athleteId },
    query: { v: version },
  });
}

/**
 * A photo to look at, never to change. `hasPhoto: false` asks for nothing; a photo that fails to
 * load shows the initials. Lazy, since a list shows many and the route sends the stored file.
 */
export function AthleteAvatar({
  athleteId,
  name,
  hasPhoto,
  className,
}: {
  athleteId: string;
  name: string;
  hasPhoto: boolean;
  className: string;
}) {
  const src = useAthletePhotoUrl(athleteId);
  return (
    <Avatar
      src={hasPhoto ? src : null}
      name={name}
      alt={`Foto de ${name}`}
      className={className}
      loading="lazy"
    />
  );
}

/**
 * The athlete's photo in the profile header, or the initials when there is none (404
 * `photo_not_found`). The image is the photo route itself, same origin and session cookie, because
 * the CSP allows `img-src 'self'` only. `accept="image/*"` lets a phone offer its camera.
 */
export function AthletePhoto({
  athleteId,
  name,
  canChange,
}: {
  athleteId: string;
  name: string;
  canChange: boolean;
}) {
  const queryClient = useQueryClient();
  const src = useAthletePhotoUrl(athleteId);
  const { upload, busy } = usePhotoUpload({
    send: (photo) =>
      putApiAthletesByIdPhoto({ path: { id: athleteId }, body: { photo }, throwOnError: true }),
    // An athlete's own photo is also the one of their account and of the header.
    onSent: () =>
      setOwnPhoto(queryClient, ({ derived }) => derived.athleteIds.includes(athleteId), true),
  });

  function choose(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    // Cleared so choosing the same file again (after a refusal) still fires `change`.
    input.value = '';
    if (file) upload(file);
  }

  return (
    <PhotoFrame label={canChange ? (busy ? 'Enviando…' : 'Alterar foto') : null}>
      <Avatar
        src={src}
        name={name}
        alt={`Foto de ${name}`}
        className={cn('size-20 text-2xl md:size-16 md:text-xl', busy && 'opacity-50')}
      />
      {canChange && (
        <input type="file" accept="image/*" className="sr-only" disabled={busy} onChange={choose} />
      )}
    </PhotoFrame>
  );
}

/** With a `label` the whole photo is the target that changes it, marked by the camera. */
function PhotoFrame({ label, children }: { label: string | null; children: ReactNode }) {
  if (label === null) return <div className="shrink-0">{children}</div>;
  return (
    <Tooltip label={label}>
      <label className="relative shrink-0 cursor-pointer rounded-full focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-ring">
        {children}
        <span className="sr-only">{label}</span>
        <span className="absolute -right-1 -bottom-1 flex size-7 items-center justify-center rounded-full border border-border bg-background text-foreground">
          <Camera aria-hidden="true" className="size-4" />
        </span>
      </label>
    </Tooltip>
  );
}
