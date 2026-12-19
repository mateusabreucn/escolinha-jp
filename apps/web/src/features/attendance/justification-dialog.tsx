import {
  postApiAthletesByIdAttendanceJustificationsMutation,
  type AttendanceJustification,
} from '@escolinha/api-client';
import {
  attendanceJustificationBodySchema,
  JUSTIFICATION_ATTACHMENT_MAX_BYTES,
  JUSTIFICATION_ATTACHMENT_TYPES,
  justificationPeriodErrors,
  justificationPeriodMonths,
  localDay,
  MAX_JUSTIFICATION_DAYS_AHEAD,
  MAX_JUSTIFICATION_REASON_LENGTH,
} from '@escolinha/shared';
import { useMutation } from '@tanstack/react-query';
import { useId, useState, type FormEvent } from 'react';
import { FileUploadButton } from '@/components/file-upload-button';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { FormField, TEXTAREA_CLASS } from '@/features/athletes/tab-states';
import { messageForError, readApiError } from '@/features/auth/api-error';
import { formatFileSize } from '@/features/enrollments/labels';
import { DialogActions, FormError } from '@/features/groups/ui-parts';
import { addDays } from '@/features/trainings/assignment-labels';
import {
  ATTACHMENT_HINT,
  ATTACHMENT_LABEL,
  ATTACHMENT_TOO_LARGE,
  ATTACHMENT_WRONG_TYPE,
  DATE_REQUIRED,
  FORBIDDEN,
  FROM_REQUIRED,
  REASON_INVALID,
  REASON_REQUIRED,
  REASON_TOO_LONG,
  SEND_ERROR,
  SEND_JUSTIFICATION,
  TO_REQUIRED,
  periodErrorMessages,
  periodLabel,
  notSent,
} from './justification-labels';
import { useInvalidateAttendance } from './use-invalidate-attendance';
import { useMounted } from './use-mounted';

type Mode = 'day' | 'period';

interface FieldErrors {
  from?: string;
  to?: string;
  reason?: string;
  file?: string;
  form?: string;
}

/** The chosen attachment: a file to send, or one the panel refused and why. */
type Attachment = { file: File } | { refusal: string } | null;

function chosen(file: File): Attachment {
  if (file.size > JUSTIFICATION_ATTACHMENT_MAX_BYTES) return { refusal: ATTACHMENT_TOO_LARGE };
  // A phone may give no type at all: the API reads it from the content anyway.
  if (
    file.type !== '' &&
    !(JUSTIFICATION_ATTACHMENT_TYPES as readonly string[]).includes(file.type)
  ) {
    return { refusal: ATTACHMENT_WRONG_TYPE };
  }
  return { file };
}

function reasonError(reason: string): string {
  const length = reason.trim().length;
  if (length === 0) return REASON_REQUIRED;
  return length > MAX_JUSTIFICATION_REASON_LENGTH ? REASON_TOO_LONG : REASON_INVALID;
}

/**
 * Where the API's refusal goes: under the dates, under the attachment, or on the form. Only
 * messages the API writes for the screen are shown.
 */
function apiErrors(error: unknown, mode: Mode): FieldErrors {
  const apiError = readApiError(error);
  switch (apiError?.code) {
    case 'invalid_justification_period':
    case 'attendance_month_closed':
      return mode === 'day' ? { from: apiError.message } : { to: apiError.message };
    case 'file_too_large':
    case 'file_type_not_allowed':
      return { file: apiError.message };
    case 'forbidden':
      return { form: FORBIDDEN };
    default:
      return {
        form: messageForError(
          error,
          ['athlete_not_found', 'invalid_justification', 'rate_limited'],
          SEND_ERROR,
        ),
      };
  }
}

function ModeChoice({ mode, onChange }: { mode: Mode; onChange: (mode: Mode) => void }) {
  const name = useId();
  const options: [Mode, string][] = [
    ['day', 'Um dia'],
    ['period', 'Um período'],
  ];
  return (
    <fieldset>
      <legend className="mb-1 text-sm font-medium">Quando?</legend>
      <div className="flex flex-wrap gap-x-6">
        {options.map(([value, label]) => (
          <label key={value} className="flex min-h-11 items-center gap-2 text-sm">
            <input
              type="radio"
              name={name}
              className="size-5 accent-primary"
              checked={mode === value}
              onChange={() => onChange(value)}
            />
            {label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/**
 * "Enviar justificativa" (M6-D14): one day or a period, the reason and an optional attachment. The
 * shared period rules answer at once; whether a month is closed is left to the API, which alone
 * knows about reopenings. The reason and the file are health data: they live in this form and in
 * the request, never in the address, the browser's storage or the console.
 */
export function JustificationDialog({
  athleteId,
  onClose,
  onSent,
  onFailed,
}: {
  athleteId: string;
  onClose: () => void;
  onSent: (justification: AttendanceJustification) => void;
  /** The upload failed after the form was closed: nobody is looking at its error any more. */
  onFailed: (message: string) => void;
}) {
  const id = useId();
  const [mode, setMode] = useState<Mode>('day');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [reason, setReason] = useState('');
  const [attachment, setAttachment] = useState<Attachment>(null);
  const [errors, setErrors] = useState<FieldErrors>({});
  const invalidate = useInvalidateAttendance();
  const mounted = useMounted();
  const send = useMutation({
    ...postApiAthletesByIdAttendanceJustificationsMutation(),
    // On the mutation itself, so it also runs when the form was closed during a slow upload.
    onSuccess: () => void invalidate(),
    onError: (error, { body }) => {
      if (mounted.current) setErrors(apiErrors(error, mode));
      else onFailed(notSent(periodLabel(body), error));
    },
  });
  const today = localDay(new Date());
  const latest = addDays(today, MAX_JUSTIFICATION_DAYS_AHEAD);
  const file = attachment && 'file' in attachment ? attachment.file : null;
  const refusal = attachment && 'refusal' in attachment ? attachment.refusal : undefined;
  const fileError = refusal ?? errors.file;

  /** A new choice, or none: what the API said about the previous one goes with it. */
  function replaceAttachment(next: Attachment) {
    setAttachment(next);
    setErrors((current) => {
      const rest = { ...current };
      delete rest.file;
      return rest;
    });
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    const found: FieldErrors = {};
    const end = mode === 'day' ? fromDate : toDate;
    if (fromDate === '') found.from = mode === 'day' ? DATE_REQUIRED : FROM_REQUIRED;
    if (mode === 'period' && toDate === '') found.to = TO_REQUIRED;
    if (fromDate !== '' && end !== '') {
      // Every month counts as open here: a closed one may have been reopened (M6-D12).
      const months = justificationPeriodMonths(fromDate, end);
      for (const error of justificationPeriodErrors(fromDate, end, today, months)) {
        if (error === 'month_closed') continue;
        const field = mode === 'day' || error === 'invalid_date' ? 'from' : 'to';
        found[field] ??= periodErrorMessages[error];
      }
    }
    const parsedReason = attendanceJustificationBodySchema.shape.reason.safeParse(reason);
    if (!parsedReason.success) found.reason = reasonError(reason);
    setErrors(found);
    // A refused attachment stops the form: nobody believes a certificate went along.
    if (Object.keys(found).length > 0 || refusal !== undefined || !parsedReason.success) return;

    send.mutate(
      {
        path: { id: athleteId },
        body: { fromDate, toDate: end, reason: parsedReason.data, ...(file ? { file } : {}) },
      },
      { onSuccess: onSent },
    );
  }

  function dateField(
    field: 'from' | 'to',
    label: string,
    value: string,
    onChange: (value: string) => void,
  ) {
    const inputId = `${id}-${field}`;
    return (
      <FormField id={inputId} label={label} error={errors[field]}>
        {(describedBy) => (
          <Input
            id={inputId}
            type="date"
            max={latest}
            value={value}
            aria-invalid={errors[field] !== undefined}
            aria-describedby={describedBy}
            onChange={(event) => onChange(event.target.value)}
          />
        )}
      </FormField>
    );
  }

  const reasonId = `${id}-reason`;
  const fileId = `${id}-file`;
  return (
    <Dialog title={SEND_JUSTIFICATION} onClose={onClose}>
      <form noValidate onSubmit={submit} className="flex flex-col gap-3">
        <ModeChoice
          mode={mode}
          onChange={(value) => {
            setMode(value);
            setErrors({});
          }}
        />
        {mode === 'day' ? (
          dateField('from', 'Data', fromDate, setFromDate)
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            {dateField('from', 'De', fromDate, setFromDate)}
            {dateField('to', 'Até', toDate, setToDate)}
          </div>
        )}
        <FormField
          id={reasonId}
          label="Motivo"
          error={errors.reason}
          hint={`Até ${MAX_JUSTIFICATION_REASON_LENGTH} caracteres. Só a família, os(as) treinadores(as) do atleta e a gestão veem.`}
        >
          {(describedBy) => (
            <textarea
              id={reasonId}
              rows={4}
              autoComplete="off"
              className={TEXTAREA_CLASS}
              value={reason}
              aria-invalid={errors.reason !== undefined}
              aria-describedby={describedBy}
              onChange={(event) => setReason(event.target.value)}
            />
          )}
        </FormField>
        <div className="flex flex-col gap-1">
          <FileUploadButton
            id={fileId}
            accept={JUSTIFICATION_ATTACHMENT_TYPES.join(',')}
            describedBy={fileError ? `${fileId}-hint ${fileId}-error` : `${fileId}-hint`}
            invalid={fileError !== undefined}
            disabled={send.isPending}
            onChoose={(picked) => {
              if (picked) replaceAttachment(chosen(picked));
            }}
          >
            {ATTACHMENT_LABEL}
          </FileUploadButton>
          <p id={`${fileId}-hint`} className="text-sm text-muted-foreground">
            {ATTACHMENT_HINT}
          </p>
          {file && (
            <p className="wrap-anywhere text-sm">
              Arquivo escolhido: {file.name} ({formatFileSize(file.size)})
            </p>
          )}
          {fileError && (
            <p id={`${fileId}-error`} role="alert" className="text-sm font-medium text-danger">
              {fileError}
            </p>
          )}
          {attachment && (
            <Button
              type="button"
              variant="secondary"
              className="self-start"
              onClick={() => replaceAttachment(null)}
            >
              Remover arquivo
            </Button>
          )}
        </div>
        {errors.form && <FormError>{errors.form}</FormError>}
        <DialogActions submitLabel="Enviar" pending={send.isPending} onCancel={onClose} />
      </form>
    </Dialog>
  );
}
