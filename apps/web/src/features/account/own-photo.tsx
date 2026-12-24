import { deleteApiMePhotoMutation, putApiMePhoto } from '@escolinha/api-client';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useId, useRef, useState } from 'react';
import { FileUploadButton } from '@/components/file-upload-button';
import { renewPhotos } from '@/components/photo/photo-version';
import { usePhotoUpload } from '@/components/photo/use-photo-upload';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { toast } from '@/components/ui/sonner';
import { messageForError } from '@/features/auth/api-error';
import { FormError } from '@/features/groups/ui-parts';
import { setOwnPhoto, type PhotoUser } from './own-photo-state';

const REMOVE_ERROR = 'Não foi possível remover a foto. Tente novamente.';

const isAthlete = (user: PhotoUser) => user.derived.athleteIds.length > 0;

/** "Enviar foto" or "Trocar foto", and "Remover foto" when there is one. */
export function OwnPhotoActions({ user }: { user: PhotoUser }) {
  const queryClient = useQueryClient();
  const inputId = useId();
  const noteId = useId();
  const input = useRef<HTMLInputElement>(null);
  const [confirming, setConfirming] = useState(false);
  // What had the focus is disabled or gone after a change: it goes to the button that stays.
  const refocus = useRef(false);
  const { upload, busy } = usePhotoUpload({
    send: (photo) => putApiMePhoto({ body: { photo }, throwOnError: true }),
    onSent: () => setOwnPhoto(queryClient, ({ id }) => id === user.id, true),
  });

  useEffect(() => {
    if (busy || confirming || !refocus.current) return;
    // Something else has the focus: "Remover foto", about to go, or what the person moved on to.
    if (document.activeElement !== document.body) return;
    refocus.current = false;
    input.current?.focus();
  }, [busy, confirming, user.hasPhoto]);

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-2">
        <FileUploadButton
          id={inputId}
          ref={input}
          accept="image/*"
          describedBy={isAthlete(user) ? noteId : undefined}
          disabled={busy}
          className="text-base md:min-h-control md:text-sm"
          onChoose={(file) => {
            if (!file) return;
            refocus.current = true;
            upload(file);
          }}
        >
          {busy ? 'Enviando…' : user.hasPhoto ? 'Trocar foto' : 'Enviar foto'}
        </FileUploadButton>
        {user.hasPhoto && (
          <Button
            type="button"
            variant="secondary"
            disabled={busy}
            onClick={() => setConfirming(true)}
          >
            Remover foto
          </Button>
        )}
      </div>
      {isAthlete(user) && (
        <p id={noteId} className="text-sm text-muted-foreground">
          Esta foto é a mesma do seu perfil de atleta.
        </p>
      )}
      {confirming && (
        <RemovePhotoDialog
          user={user}
          onRemoved={() => {
            refocus.current = true;
          }}
          onClose={() => setConfirming(false)}
        />
      )}
    </div>
  );
}

function RemovePhotoDialog({
  user,
  onRemoved,
  onClose,
}: {
  user: PhotoUser;
  onRemoved: () => void;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const remove = useMutation({
    ...deleteApiMePhotoMutation(),
    networkMode: 'always',
    onSuccess: () => {
      renewPhotos(queryClient);
      setOwnPhoto(queryClient, ({ id }) => id === user.id, false);
      toast.success('Foto removida.');
      onRemoved();
      onClose();
    },
  });

  return (
    <Dialog title="Remover sua foto?" role="alertdialog" onClose={onClose}>
      <div className="flex flex-col gap-4">
        <p className="text-sm">
          No lugar dela aparecem as iniciais do seu nome.
          {isAthlete(user) && ' Ela também sai do seu perfil de atleta.'}
        </p>
        {remove.isError && (
          <FormError>{messageForError(remove.error, ['forbidden'], REMOVE_ERROR)}</FormError>
        )}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button
            type="button"
            variant="danger"
            loading={remove.isPending}
            onClick={() => remove.mutate({})}
          >
            Remover
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
