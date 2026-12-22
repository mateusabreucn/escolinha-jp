import { postApiParticipationsByIdTravelAuthorizationsMutation } from '@escolinha/api-client';
import { useMutation } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { FileUploadButton } from '@/components/file-upload-button';
import { toast } from '@/components/ui/sonner';
import { FormError } from '@/features/groups/ui-parts';
import { useInvalidateFamilyEvents, useInvalidateParticipants } from './event-queries';
import { eventErrorMessage } from './labels';

/** The API refuses more than 10 MB (M7-D11); the panel says so before the upload starts. */
const MAX_BYTES = 10 * 1024 * 1024;
const ACCEPTED = 'application/pdf,image/jpeg,image/png';
const HINT = 'PDF ou foto (JPEG ou PNG), até 10 MB.';
const TOO_LARGE = 'O arquivo passa de 10 MB. Escolha um arquivo menor.';
const FAILED = 'Não foi possível enviar a autorização. Tente novamente.';
const SENT = 'Autorização enviada. Ela aguarda a análise da fundação.';

/**
 * Sends the signed term as a new version, for a guardian or for management (M7-D11). It stays
 * mounted when `canUpload` turns false, so the outcome of the last send is still on screen.
 */
export function AuthorizationUpload({
  participationId,
  canUpload,
  label,
}: {
  participationId: string;
  canUpload: boolean;
  label: string;
}) {
  const inputId = useId();
  const hintId = useId();
  const [tooLarge, setTooLarge] = useState(false);
  const participants = useInvalidateParticipants();
  const family = useInvalidateFamilyEvents();
  // Success or not, the state is read again: someone else may have sent or reviewed first.
  const upload = useMutation({
    ...postApiParticipationsByIdTravelAuthorizationsMutation(),
    onSuccess: () => toast.success(SENT),
    onError: (error) => toast.error(eventErrorMessage(error, FAILED)),
    onSettled: () => {
      participants();
      void family();
    },
  });

  function choose(file: File | undefined) {
    if (!file) return;
    upload.reset();
    setTooLarge(file.size > MAX_BYTES);
    if (file.size > MAX_BYTES) return;
    upload.mutate({ path: { id: participationId }, body: { file } });
  }

  if (!canUpload && !tooLarge) return null;

  return (
    <div className="flex min-w-0 flex-col items-start gap-1">
      {canUpload && (
        <>
          <FileUploadButton
            id={inputId}
            accept={ACCEPTED}
            describedBy={hintId}
            disabled={upload.isPending}
            onChoose={choose}
          >
            {upload.isPending ? 'Enviando…' : label}
          </FileUploadButton>
          <p id={hintId} className="text-sm text-muted-foreground">
            {HINT}
          </p>
        </>
      )}
      {tooLarge && <FormError>{TOO_LARGE}</FormError>}
    </div>
  );
}
