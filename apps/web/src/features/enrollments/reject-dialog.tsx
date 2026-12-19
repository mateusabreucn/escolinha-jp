import { postApiEnrollmentsByIdRejectMutation } from '@escolinha/api-client';
import { useMutation } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { messageForError } from '@/features/auth/api-error';
import { ENROLLMENT_ERROR_CODES, GENERIC_ENROLLMENT_ERROR } from './labels';
import { useInvalidateEnrollments } from './use-invalidate-enrollments';

const REASON_REQUIRED = 'Informe o motivo da recusa.';

/** Asks for the reason (required) before rejecting. No email goes out: management calls the family. */
export function RejectDialog({
  enrollmentId,
  athleteName,
  onClose,
}: {
  enrollmentId: string;
  athleteName: string;
  onClose: () => void;
}) {
  const [reason, setReason] = useState('');
  const [missing, setMissing] = useState(false);
  const invalidate = useInvalidateEnrollments();
  const reject = useMutation({
    ...postApiEnrollmentsByIdRejectMutation(),
    // Here and not on `mutate`: this runs even when the dialog was closed while sending.
    onSuccess: () => void invalidate(),
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    const trimmed = reason.trim();
    if (trimmed === '') {
      setMissing(true);
      return;
    }
    reject.mutate(
      { path: { id: enrollmentId }, body: { reason: trimmed } },
      { onSuccess: () => onClose() },
    );
  }

  return (
    <Dialog role="alertdialog" title="Recusar inscrição?" onClose={onClose}>
      <form noValidate onSubmit={submit} className="flex flex-col gap-4">
        <p className="text-sm">
          A inscrição de {athleteName} será recusada. A fundação não envia e-mail: entre em contato
          com a família.
        </p>
        <div className="flex flex-col gap-1">
          <Label htmlFor="reject-reason">Motivo da recusa</Label>
          <textarea
            id="reject-reason"
            rows={4}
            maxLength={1000}
            value={reason}
            aria-invalid={missing}
            aria-describedby={missing ? 'reject-reason-error' : undefined}
            className="w-full rounded-md border border-border bg-background px-3 py-2 text-base focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary aria-invalid:border-danger"
            onChange={(event) => {
              setReason(event.target.value);
              setMissing(false);
            }}
          />
          {missing && (
            <p id="reject-reason-error" className="text-sm font-medium text-danger">
              {REASON_REQUIRED}
            </p>
          )}
        </div>
        {reject.isError && (
          <p role="alert" className="text-sm font-medium text-danger">
            {messageForError(reject.error, ENROLLMENT_ERROR_CODES, GENERIC_ENROLLMENT_ERROR)}
          </p>
        )}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" disabled={reject.isPending}>
            {reject.isPending ? 'Enviando…' : 'Recusar inscrição'}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
