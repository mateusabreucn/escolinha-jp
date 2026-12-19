import type { PostImageItem } from '@escolinha/api-client';
import { feedErrorLabels, POST_IMAGE_CAPTION_MAX_LENGTH, POST_MAX_IMAGES } from '@escolinha/shared';
import { ArrowDown, ArrowUp, Trash2 } from 'lucide-react';
import { useId } from 'react';
import { FileUploadButton } from '@/components/file-upload-button';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { FormError, StatusNote } from '@/features/groups/ui-parts';
import { DEFAULT_IMAGE_ALT, IMAGE_SIZE_ERROR, IMAGE_TYPE_ERROR, postImageUrl } from './labels';

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const ACCEPTED_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const ACCEPT_ATTR = 'image/jpeg,image/png,image/webp';

export type QueuedImageStatus = 'queued' | 'uploading' | 'uploaded' | 'error';

export interface QueuedImage {
  localId: string;
  file: File;
  previewUrl: string | null;
  caption: string;
  status: QueuedImageStatus;
  error: string | null;
}

export interface ExistingImageState {
  item: PostImageItem;
  removing: boolean;
  error: string | null;
}

export interface PostImageUploaderProps {
  postId?: string | undefined;
  existingImages: readonly ExistingImageState[];
  queuedImages: readonly QueuedImage[];
  pickerError: string | null;
  disabled?: boolean | undefined;
  onAddFile: (file: File) => void;
  onPickerError: (message: string | null) => void;
  onCaptionChange: (localId: string, caption: string) => void;
  onMoveQueued: (index: number, direction: -1 | 1) => void;
  onRemoveQueued: (localId: string) => void;
  onRetryQueued: (localId: string) => void;
  onRemoveExisting: (fileId: string) => void;
}

export function createPreviewUrl(file: File): string | null {
  if (typeof URL.createObjectURL !== 'function') return null;
  return URL.createObjectURL(file);
}

export function revokePreviewUrl(url: string | null): void {
  if (url && typeof URL.revokeObjectURL === 'function') {
    URL.revokeObjectURL(url);
  }
}

export function PostImageUploader({
  postId,
  existingImages,
  queuedImages,
  pickerError,
  disabled,
  onAddFile,
  onPickerError,
  onCaptionChange,
  onMoveQueued,
  onRemoveQueued,
  onRetryQueued,
  onRemoveExisting,
}: PostImageUploaderProps) {
  const inputId = useId();
  const hintId = useId();
  const totalCount = existingImages.length + queuedImages.length;

  function handleChoose(file: File | undefined) {
    if (!file) return;
    if (totalCount >= POST_MAX_IMAGES) {
      onPickerError(feedErrorLabels.too_many_images);
      return;
    }
    if (file.type && !ACCEPTED_TYPES.has(file.type)) {
      onPickerError(IMAGE_TYPE_ERROR);
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      onPickerError(IMAGE_SIZE_ERROR);
      return;
    }
    onPickerError(null);
    onAddFile(file);
  }

  return (
    <div className="flex min-w-0 flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <FileUploadButton
          id={inputId}
          accept={ACCEPT_ATTR}
          describedBy={hintId}
          disabled={disabled}
          onChoose={handleChoose}
        >
          Adicionar imagem
        </FileUploadButton>
        <p className="text-sm text-muted-foreground">
          {totalCount} de {POST_MAX_IMAGES} imagens
        </p>
      </div>

      <p id={hintId} className="text-sm text-muted-foreground">
        JPEG, PNG ou WebP, até 5 MB cada. Máximo de {POST_MAX_IMAGES} imagens.
      </p>

      {pickerError && <FormError>{pickerError}</FormError>}

      {existingImages.length > 0 && postId && (
        <ul aria-label="Imagens salvas" className="flex flex-col gap-3">
          {existingImages.map(({ item, removing, error }, idx) => (
            <li
              key={item.fileId}
              className="flex flex-col gap-3 rounded-md border border-border p-3 sm:flex-row sm:items-start"
            >
              <img
                src={postImageUrl(postId, item.fileId)}
                alt={item.caption || DEFAULT_IMAGE_ALT}
                className="h-24 w-full shrink-0 rounded-md border border-border object-cover sm:w-28"
              />
              <div className="flex min-w-0 flex-1 flex-col gap-2">
                <p className="text-sm text-foreground [overflow-wrap:anywhere]">
                  {item.caption || 'Sem legenda'}
                </p>
                {error && <FormError>{error}</FormError>}
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={disabled || removing}
                    aria-label={`Remover imagem ${idx + 1}`}
                    onClick={() => onRemoveExisting(item.fileId)}
                  >
                    <Trash2 aria-hidden className="size-4" />
                    {removing ? 'Removendo…' : 'Remover'}
                  </Button>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}

      {queuedImages.length > 0 && (
        <ul aria-label="Novas imagens" className="flex flex-col gap-3">
          {queuedImages.map((img, index) => {
            const displayNumber = existingImages.length + index + 1;
            const captionId = `${inputId}-caption-${img.localId}`;
            const locked = img.status === 'uploading' || img.status === 'uploaded';
            return (
              <li
                key={img.localId}
                className="flex flex-col gap-3 rounded-md border border-border p-3 sm:flex-row sm:items-start"
              >
                {img.previewUrl && (
                  <img
                    src={img.previewUrl}
                    alt={img.caption || img.file.name}
                    className="h-24 w-full shrink-0 rounded-md border border-border object-cover sm:w-28"
                  />
                )}
                <div className="flex min-w-0 flex-1 flex-col gap-2">
                  <p className="truncate text-sm font-medium text-foreground">{img.file.name}</p>

                  <div className="flex flex-col gap-1">
                    <Label htmlFor={captionId}>Legenda da imagem {displayNumber}</Label>
                    <Input
                      id={captionId}
                      value={img.caption}
                      maxLength={POST_IMAGE_CAPTION_MAX_LENGTH}
                      disabled={disabled || locked}
                      placeholder="Legenda opcional (até 200 caracteres)"
                      onChange={(event) => onCaptionChange(img.localId, event.currentTarget.value)}
                    />
                  </div>

                  {img.status === 'uploading' && (
                    <p role="status" className="text-sm text-muted-foreground">
                      Enviando imagem…
                    </p>
                  )}
                  {img.status === 'uploaded' && <StatusNote>Imagem enviada.</StatusNote>}
                  {img.status === 'error' && img.error && (
                    <div className="flex flex-col items-start gap-2">
                      <FormError>{img.error}</FormError>
                      <Button
                        type="button"
                        variant="secondary"
                        disabled={disabled}
                        onClick={() => onRetryQueued(img.localId)}
                      >
                        Tentar novamente
                      </Button>
                    </div>
                  )}

                  {!locked && (
                    <div className="flex flex-wrap gap-2">
                      <Button
                        type="button"
                        variant="secondary"
                        disabled={disabled || index === 0}
                        aria-label={`Mover imagem ${displayNumber} para cima`}
                        onClick={() => onMoveQueued(index, -1)}
                      >
                        <ArrowUp aria-hidden className="size-4" />
                        Subir
                      </Button>
                      <Button
                        type="button"
                        variant="secondary"
                        disabled={disabled || index === queuedImages.length - 1}
                        aria-label={`Mover imagem ${displayNumber} para baixo`}
                        onClick={() => onMoveQueued(index, 1)}
                      >
                        <ArrowDown aria-hidden className="size-4" />
                        Descer
                      </Button>
                      <Button
                        type="button"
                        variant="secondary"
                        disabled={disabled}
                        aria-label={`Remover imagem ${displayNumber}`}
                        onClick={() => onRemoveQueued(img.localId)}
                      >
                        <Trash2 aria-hidden className="size-4" />
                        Remover
                      </Button>
                    </div>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
