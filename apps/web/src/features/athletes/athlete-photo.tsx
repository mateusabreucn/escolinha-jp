import { client, putApiAthletesByIdPhotoMutation } from '@escolinha/api-client';
import { useMutation } from '@tanstack/react-query';
import { Camera } from 'lucide-react';
import { useState, type ChangeEvent, type ReactNode } from 'react';
import { Tooltip } from '@/components/ui/tooltip';
import { messageForError } from '@/features/auth/api-error';
import { ImageUnreadableError, resizeImage } from '@/lib/image-resize';
import { cn } from '@/lib/utils';
import { ATHLETE_ERROR_CODES } from './labels';
import { toast } from '@/components/ui/sonner';

/** The API refuses a photo over 5 MB (M4-D5); the panel checks the shrunk file and says so before the upload starts. */
const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
const TOO_LARGE = 'A foto passa de 5 MB. Escolha uma imagem menor.';
const UNREADABLE = 'Não foi possível ler a imagem. Escolha outra foto.';
const PHOTO_ERROR = 'Não foi possível enviar a foto. Tente novamente.';

/** "Maria Souza" becomes "MS"; one name gives one letter. */
function initialsOf(name: string): string {
  const words = name.split(/\s+/).filter((word) => word !== '');
  const first = words[0]?.[0] ?? '';
  const last = words.length > 1 ? (words[words.length - 1]?.[0] ?? '') : '';
  return `${first}${last}`.toLocaleUpperCase('pt-BR');
}

/** The photo route itself: same origin and session cookie, as the CSP's `img-src 'self'` asks. */
const photoUrl = (athleteId: string) =>
  client.buildUrl({ url: '/api/athletes/{id}/photo', path: { id: athleteId } });

/** The round frame of a photo; `src: null` shows the initials. */
function PhotoCircle({
  src,
  name,
  className,
  loading,
  onError,
}: {
  src: string | null;
  name: string;
  className: string;
  loading?: 'lazy';
  onError: () => void;
}) {
  return (
    <div
      className={cn(
        'flex shrink-0 items-center justify-center overflow-hidden rounded-full border border-border bg-muted font-semibold text-muted-foreground',
        className,
      )}
    >
      {src === null ? (
        <span aria-hidden="true">{initialsOf(name)}</span>
      ) : (
        <img
          src={src}
          alt={`Foto de ${name}`}
          loading={loading}
          className="size-full object-cover"
          onError={onError}
        />
      )}
    </div>
  );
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
  const [failed, setFailed] = useState(false);
  return (
    <PhotoCircle
      src={hasPhoto && !failed ? photoUrl(athleteId) : null}
      name={name}
      className={className}
      loading="lazy"
      onError={() => setFailed(true)}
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
  const [missing, setMissing] = useState(false);
  const [version, setVersion] = useState(0);
  const [preparing, setPreparing] = useState(false);
  const upload = useMutation(putApiAthletesByIdPhotoMutation());
  const busy = preparing || upload.isPending;

  const base = photoUrl(athleteId);
  const src = version === 0 ? base : `${base}?v=${version}`;

  async function choose(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    // Cleared so choosing the same file again (after a refusal) still fires `change`.
    input.value = '';
    if (!file) return;
    // Scaled on the phone first: the list shows up to 25 photos in 48 px circles. A picture the
    // browser cannot read is not uploaded. The size limit applies to the shrunk file.
    setPreparing(true);
    let photo: File;
    try {
      photo = await resizeImage(file);
    } catch (error) {
      toast.error(error instanceof ImageUnreadableError ? UNREADABLE : PHOTO_ERROR);
      return;
    } finally {
      setPreparing(false);
    }
    if (photo.size > MAX_PHOTO_BYTES) {
      toast.error(TOO_LARGE);
      return;
    }
    upload.mutate(
      { path: { id: athleteId }, body: { photo } },
      {
        onSuccess: () => {
          setMissing(false);
          setVersion(Date.now());
          toast.success('Foto atualizada.');
        },
        onError: (error) => toast.error(messageForError(error, ATHLETE_ERROR_CODES, PHOTO_ERROR)),
      },
    );
  }

  return (
    <PhotoFrame label={canChange ? (busy ? 'Enviando…' : 'Alterar foto') : null}>
      <PhotoCircle
        src={missing ? null : src}
        name={name}
        className={cn('size-20 text-2xl md:size-16 md:text-xl', busy && 'opacity-50')}
        onError={() => setMissing(true)}
      />
      {canChange && (
        <input
          type="file"
          accept="image/*"
          className="sr-only"
          disabled={busy}
          onChange={(event) => void choose(event)}
        />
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
