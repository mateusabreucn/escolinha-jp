import { postApiDocumentsByIdRequestResubmissionMutation } from '@escolinha/api-client';
import { useMutation } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { readApiError } from '@/features/auth/api-error';
import { ACTION_ERROR, REVIEW_CONFLICT_MESSAGES } from './labels';
import { useInvalidateDocuments } from './use-invalidate-documents';

const NOTE_REQUIRED = 'Explique o que precisa ser corrigido.';
const MAX_NOTE_LENGTH = 500;

/**
 * Asks for the note (required, shown to the family in the folder; the email never carries it)
 * before asking for a resubmission. A 409 closes the dialog: the queue is refetched and `onConflict`
 * tells the reviewer why.
 */
export function ResubmissionDialog({
  documentId,
  athleteName,
  onClose,
  onConflict,
}: {
  documentId: string;
  athleteName: string;
  onClose: () => void;
  onConflict: (message: string) => void;
}) {
  const [note, setNote] = useState('');
  const [missing, setMissing] = useState(false);
  const invalidate = useInvalidateDocuments();
  const request = useMutation({
    ...postApiDocumentsByIdRequestResubmissionMutation(),
    // Here and not on `mutate`: these run even when the dialog was closed while sending.
    onSuccess: () => void invalidate(),
    onError: (error) => {
      if (REVIEW_CONFLICT_MESSAGES[readApiError(error)?.code ?? ''] !== undefined) {
        void invalidate();
      }
    },
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    const trimmed = note.trim();
    if (trimmed === '') {
      setMissing(true);
      return;
    }
    request.mutate(
      { path: { id: documentId }, body: { note: trimmed } },
      {
        onSuccess: () => onClose(),
        onError: (error) => {
          const message = REVIEW_CONFLICT_MESSAGES[readApiError(error)?.code ?? ''];
          if (message === undefined) return;
          onClose();
          onConflict(message);
        },
      },
    );
  }

  const failed =
    request.isError && !REVIEW_CONFLICT_MESSAGES[readApiError(request.error)?.code ?? ''];

  return (
    <Dialog title="Pedir reenvio" onClose={onClose}>
      <form noValidate onSubmit={submit} className="flex flex-col gap-4">
        <p className="text-sm">
          A família de {athleteName} verá este recado na pasta de documentos e receberá um e-mail
          avisando do reenvio. O e-mail não leva o recado.
        </p>
        <div className="flex flex-col gap-1">
          <Label htmlFor="resubmission-note">O que precisa ser corrigido</Label>
          <textarea
            id="resubmission-note"
            rows={4}
            maxLength={MAX_NOTE_LENGTH}
            value={note}
            aria-invalid={missing}
            aria-describedby={missing ? 'resubmission-note-error' : undefined}
            className="w-full rounded-md border border-border bg-background px-3 py-2 text-base focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary aria-invalid:border-danger"
            onChange={(event) => {
              setNote(event.target.value);
              setMissing(false);
            }}
          />
          {missing && (
            <p id="resubmission-note-error" className="text-sm font-medium text-danger">
              {NOTE_REQUIRED}
            </p>
          )}
        </div>
        {failed && (
          <p role="alert" className="text-sm font-medium text-danger">
            {ACTION_ERROR}
          </p>
        )}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" disabled={request.isPending}>
            {request.isPending ? 'Enviando…' : 'Pedir reenvio'}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
