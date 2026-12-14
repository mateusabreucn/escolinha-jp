import { postApiSiteImagesMutation } from '@escolinha/api-client';
import { useMutation } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { FileUploadButton } from '@/components/file-upload-button';
import {
  IMAGE_ACCEPT,
  IMAGE_MAX_BYTES,
  IMAGE_SIZE_ERROR,
  IMAGE_TYPE_ERROR,
  siteErrorMessage,
} from './labels';
import { FieldError } from './site-parts';

export interface SiteImage {
  fileId: string;
  url: string;
}

type Purpose = 'hero' | 'about' | 'race' | 'logo';

/**
 * Uploads a picked image to `POST /site/images` right away (the API re-encodes it and returns its
 * public address, so the preview is the very file the site will show). Refuses a wrong type or
 * size before sending.
 */
export function useSiteImageUpload(purpose: Purpose, onUploaded: (image: SiteImage) => void) {
  const mutation = useMutation(postApiSiteImagesMutation());
  const [error, setError] = useState<string | null>(null);

  function upload(file: File | undefined) {
    if (!file) return;
    if (file.type && !IMAGE_ACCEPT.split(',').includes(file.type)) {
      setError(IMAGE_TYPE_ERROR);
      return;
    }
    if (file.size > IMAGE_MAX_BYTES) {
      setError(IMAGE_SIZE_ERROR);
      return;
    }
    setError(null);
    mutation.mutate(
      { body: { file, purpose } },
      {
        onSuccess: (image) => onUploaded({ fileId: image.fileId, url: image.url }),
        onError: (failure) =>
          setError(
            siteErrorMessage(failure, 'Não foi possível enviar a imagem. Tente novamente.').message,
          ),
      },
    );
  }

  return { upload, pending: mutation.isPending, error, setError };
}

/** A picture field: preview, the picker, the upload progress and its error next to it. */
export function SiteImageField({
  name,
  pickLabel,
  changeLabel,
  previewAlt,
  hint,
  image,
  pending,
  error,
  onChoose,
}: {
  /** The thing the image is: "banner" or "logo", in the field's label. */
  name: string;
  pickLabel: string;
  changeLabel: string;
  previewAlt: string;
  hint: string;
  image: SiteImage | null;
  pending: boolean;
  error: string | null;
  onChoose: (file: File | undefined) => void;
}) {
  const inputId = useId();
  const hintId = `${inputId}-hint`;
  const errorId = `${inputId}-error`;
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <span className="text-sm font-medium">{name}</span>
      {image && (
        <img
          src={image.url}
          alt={previewAlt}
          className="max-h-40 w-full rounded-md border border-border bg-muted object-contain"
        />
      )}
      <FileUploadButton
        id={inputId}
        accept={IMAGE_ACCEPT}
        describedBy={error ? `${hintId} ${errorId}` : hintId}
        invalid={error !== null}
        disabled={pending}
        onChoose={onChoose}
      >
        {image ? changeLabel : pickLabel}
      </FileUploadButton>
      <p id={hintId} className="text-sm text-muted-foreground">
        {hint}
      </p>
      {pending && (
        <p role="status" className="text-sm text-muted-foreground">
          Enviando imagem…
        </p>
      )}
      {error && <FieldError id={errorId}>{error}</FieldError>}
    </div>
  );
}
