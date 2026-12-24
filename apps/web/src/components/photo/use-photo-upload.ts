import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from '@/components/ui/sonner';
import { messageForError } from '@/features/auth/api-error';
import { ImageUnreadableError, resizeImage } from '@/lib/image-resize';
import { renewPhotos } from './photo-version';

/** The API refuses a photo over 5 MB (M4-D5); the panel checks the shrunk file and says so before the upload starts. */
const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
const TOO_LARGE = 'A foto passa de 5 MB. Escolha uma imagem menor.';
const UNREADABLE = 'Não foi possível ler a imagem. Escolha outra foto.';
const PHOTO_ERROR = 'Não foi possível enviar a foto. Tente novamente.';
/** Refusals whose own message is shown. */
const PHOTO_ERROR_CODES = [
  'forbidden',
  'not_found',
  'file_too_large',
  'file_type_not_allowed',
  'invalid_photo',
  'rate_limited',
];

class PhotoTooLargeError extends Error {}

function messageFor(error: unknown): string {
  if (error instanceof ImageUnreadableError) return UNREADABLE;
  if (error instanceof PhotoTooLargeError) return TOO_LARGE;
  return messageForError(error, PHOTO_ERROR_CODES, PHOTO_ERROR);
}

/**
 * Sends a photo of a person, for the athlete profile and "Minha conta": shrunk on the phone first
 * (a list shows many), then `send`. A picture the browser cannot read, or still over the limit once
 * shrunk, is not sent. The result is told in a toast, also when the page was left meanwhile.
 */
export function usePhotoUpload({
  send,
  onSent,
}: {
  send: (photo: File) => Promise<unknown>;
  onSent: () => void;
}) {
  const queryClient = useQueryClient();
  const upload = useMutation({
    // Without signal it fails and says so. The default would hold the photo and send it later,
    // maybe under another session.
    networkMode: 'always',
    mutationFn: async (file: File) => {
      const photo = await resizeImage(file);
      if (photo.size > MAX_PHOTO_BYTES) throw new PhotoTooLargeError();
      await send(photo);
    },
    onSuccess: () => {
      renewPhotos(queryClient);
      onSent();
      toast.success('Foto atualizada.');
    },
    onError: (error) => toast.error(messageFor(error)),
  });
  return { upload: upload.mutate, busy: upload.isPending };
}
