import {
  getApiAttendanceMonthsByMonthQueryKey,
  postApiAttendanceMonthsByMonthCloseMutation,
  postApiAttendanceMonthsByMonthReopenMutation,
} from '@escolinha/api-client';
import {
  MAX_MONTH_REOPEN_REASON_LENGTH,
  MONTH_REOPENING_DAYS,
  monthReopenBodySchema,
} from '@escolinha/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useId, useState, type FormEvent } from 'react';
import { Dialog } from '@/components/ui/dialog';
import { FormField, TEXTAREA_CLASS } from '@/features/athletes/tab-states';
import { messageForError, readApiError } from '@/features/auth/api-error';
import { DialogActions, FormError } from '@/features/groups/ui-parts';
import { monthName } from './month-labels';
import { useMounted } from './use-mounted';
import { closeError, closedNote, FORBIDDEN, reopenedNote, reopenError } from './report-labels';

/** What a month action tells the screen: the month it was about, and what to say. */
export interface MonthOutcome {
  month: string;
  ok: boolean;
  message: string;
}

/** Where the answer of an action goes, whether or not its dialog is still open. */
export interface MonthActionHandlers {
  /** The month is no longer what the dialog thought: done, or the API says why not. */
  onSettled: (outcome: MonthOutcome) => void;
  /** It failed in a way worth trying again, and nobody is looking at the dialog. */
  onFailed: (outcome: MonthOutcome) => void;
}

const REASON_REQUIRED = 'Escreva o motivo.';
const REASON_TOO_LONG = `O motivo pode ter até ${MAX_MONTH_REOPEN_REASON_LENGTH} caracteres.`;
const REASON_INVALID = 'O motivo tem caracteres que não podem ser enviados. Escreva de novo.';

/** The refusals whose pt-BR message the API writes for the screen. */
const REOPEN_REFUSALS = ['attendance_month_open', 'attendance_month_already_reopened'];
const CLOSE_REFUSALS = ['attendance_month_not_reopened'];

/**
 * What an error says to the screen: a refusal that means the month on screen is out of date (its
 * message is the API's), or nothing, when trying again may work.
 */
function refusal(error: unknown, month: string, codes: string[]): MonthOutcome | null {
  const code = readApiError(error)?.code;
  if (code === 'forbidden') return { month, ok: false, message: FORBIDDEN };
  if (code === undefined || !codes.includes(code)) return null;
  return { month, ok: false, message: messageForError(error, codes, '') };
}

function reasonError(reason: string): string {
  if (reason.trim().length === 0) return REASON_REQUIRED;
  return reason.trim().length > MAX_MONTH_REOPEN_REASON_LENGTH ? REASON_TOO_LONG : REASON_INVALID;
}

/** "Reabrir mês" (M6-D12): a reason is mandatory, and the report shows it with the author. */
export function ReopenDialog({
  month,
  onClose,
  onSettled,
  onFailed,
}: { month: string; onClose: () => void } & MonthActionHandlers) {
  const id = useId();
  const mounted = useMounted();
  const queryClient = useQueryClient();
  const [reason, setReason] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  // On the mutation itself, not on `mutate`: these also run when the dialog was closed while the
  // request was out. What was sent says which month the answer is about.
  const reopen = useMutation({
    ...postApiAttendanceMonthsByMonthReopenMutation(),
    onSuccess: (view, { path }) => {
      queryClient.setQueryData(getApiAttendanceMonthsByMonthQueryKey({ path }), view);
      onSettled({ month: path.month, ok: true, message: reopenedNote(path.month) });
    },
    onError: (error, { path }) => {
      const outcome = refusal(error, path.month, REOPEN_REFUSALS);
      if (outcome) onSettled(outcome);
      else if (!mounted.current) {
        onFailed({ month: path.month, ok: false, message: reopenError(path.month) });
      }
    },
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    const parsed = monthReopenBodySchema.safeParse({ reason });
    setProblem(parsed.success ? null : reasonError(reason));
    if (!parsed.success) return;
    reopen.mutate({ path: { month }, body: parsed.data });
  }

  return (
    <Dialog title={`Reabrir ${monthName(month)}?`} onClose={onClose}>
      <form noValidate onSubmit={submit} className="flex flex-col gap-3">
        <FormField
          id={`${id}-reason`}
          label="Motivo"
          error={problem ?? undefined}
          hint={`O motivo fica registrado no relatório, com o seu nome. A reabertura dura até ${MONTH_REOPENING_DAYS} dias, ou até você usar “Fechar mês”.`}
        >
          {(describedBy) => (
            <textarea
              id={`${id}-reason`}
              rows={4}
              autoComplete="off"
              className={TEXTAREA_CLASS}
              value={reason}
              aria-invalid={problem !== null}
              aria-describedby={describedBy}
              onChange={(event) => setReason(event.target.value)}
            />
          )}
        </FormField>
        {reopen.isError && <FormError>{reopenError(month)}</FormError>}
        <DialogActions
          submitLabel="Reabrir"
          pendingLabel="Reabrindo…"
          pending={reopen.isPending}
          onCancel={onClose}
        />
      </form>
    </Dialog>
  );
}

/** "Fechar mês" (M6-D12): ends the active reopening; nothing in that month changes afterwards. */
export function CloseDialog({
  month,
  onClose,
  onSettled,
  onFailed,
}: { month: string; onClose: () => void } & MonthActionHandlers) {
  const mounted = useMounted();
  const close = useMutation({
    ...postApiAttendanceMonthsByMonthCloseMutation(),
    onSuccess: (_empty, { path }) =>
      onSettled({ month: path.month, ok: true, message: closedNote(path.month) }),
    onError: (error, { path }) => {
      // "Este mês não está reaberto.": someone else got there first; the month is read again.
      const outcome = refusal(error, path.month, CLOSE_REFUSALS);
      if (outcome) onSettled(outcome);
      else if (!mounted.current) {
        onFailed({ month: path.month, ok: false, message: closeError(path.month) });
      }
    },
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    close.mutate({ path: { month } });
  }

  return (
    <Dialog title={`Fechar ${monthName(month)}?`} role="alertdialog" onClose={onClose}>
      <form noValidate onSubmit={submit} className="flex flex-col gap-3">
        <p>
          A chamada deste mês não poderá mais ser alterada. Justificativas já enviadas ainda podem
          ser decididas.
        </p>
        {close.isError && <FormError>{closeError(month)}</FormError>}
        <DialogActions
          submitLabel="Fechar mês"
          pendingLabel="Fechando…"
          pending={close.isPending}
          onCancel={onClose}
        />
      </form>
    </Dialog>
  );
}
