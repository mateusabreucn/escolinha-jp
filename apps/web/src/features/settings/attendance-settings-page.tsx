import {
  getApiSettingsAttendanceOptions,
  getApiSettingsAttendanceQueryKey,
  patchApiSettingsAttendanceMutation,
  type AttendanceSettings,
} from '@escolinha/api-client';
import { attendanceSettingsBodySchema, can } from '@escolinha/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, TriangleAlert } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useInvalidateAttendance } from '@/features/attendance/use-invalidate-attendance';
import { messageForError } from '@/features/auth/api-error';
import { useCurrentActor } from '@/features/auth/use-current-actor';
import { FormError, LoadingNote, RetryNote, StatusNote } from '@/features/groups/ui-parts';
import { NO_ACCESS } from './labels';

const TITLE = 'Frequência e avisos';
const SAVED = 'Configurações salvas.';
const NOTHING_TO_SAVE = 'Nenhuma alteração para salvar.';
const LOAD_ERROR = 'Não foi possível carregar as configurações.';
const SAVE_ERROR = 'Não foi possível salvar as configurações. Tente novamente.';
const FORBIDDEN = 'Você não tem permissão para fazer isto.';
/** The API's own pt-BR texts shown as they come. */
const API_CODES = ['validation_failed'];
export const NO_NOTICE_EMAIL_WARNING = 'Sem e-mail de avisos, o relatório mensal não será enviado.';

interface Values {
  threshold: string;
  minDays: string;
  email: string;
}

type Field = keyof Values;

const FIELDS: Record<Field, { body: string; error: string }> = {
  threshold: {
    body: 'lowAttendanceThreshold',
    error: 'Informe um número inteiro de 1 a 100.',
  },
  minDays: { body: 'lowAttendanceMinDays', error: 'Informe um número inteiro de 1 a 31.' },
  email: { body: 'noticeEmail', error: 'Informe um e-mail válido.' },
};

const toValues = (settings: AttendanceSettings): Values => ({
  threshold: String(settings.lowAttendanceThreshold),
  minDays: String(settings.lowAttendanceMinDays),
  email: settings.noticeEmail ?? '',
});

/** A whole number, or `NaN` for anything else: the shared schema then refuses it. */
const wholeNumber = (text: string) => (/^\d+$/.test(text.trim()) ? Number(text) : Number.NaN);

function SettingsForm({ settings }: { settings: AttendanceSettings }) {
  const queryClient = useQueryClient();
  const invalidate = useInvalidateAttendance();
  const { register, handleSubmit, reset, watch, formState } = useForm<Values>({
    defaultValues: toValues(settings),
  });
  const [errors, setErrors] = useState<Partial<Record<Field, string>>>({});
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  // On the mutation itself, not on `mutate`: the screen may have been left while it was saving,
  // and the report and the athletes' months still have to be read again with the new rules.
  const save = useMutation({
    ...patchApiSettingsAttendanceMutation(),
    onSuccess: (saved) => {
      queryClient.setQueryData(getApiSettingsAttendanceQueryKey(), saved);
      reset(toValues(saved));
      setNotice({ ok: true, text: SAVED });
      void invalidate();
    },
    onError: (error) => {
      const forbidden = messageForError(error, ['forbidden'], '') !== '';
      setNotice({
        ok: false,
        text: forbidden ? FORBIDDEN : messageForError(error, API_CODES, SAVE_ERROR),
      });
    },
  });
  const { dirtyFields } = formState;
  const noEmail = watch('email').trim() === '';

  const submit = handleSubmit((values) => {
    setNotice(null);
    // Only what was changed goes: another person's change to the rest is not overwritten.
    const body: {
      lowAttendanceThreshold?: number;
      lowAttendanceMinDays?: number;
      noticeEmail?: string;
    } = {};
    if (dirtyFields.threshold) body.lowAttendanceThreshold = wholeNumber(values.threshold);
    if (dirtyFields.minDays) body.lowAttendanceMinDays = wholeNumber(values.minDays);
    if (dirtyFields.email) body.noticeEmail = values.email.trim();
    if (Object.keys(body).length === 0) {
      setErrors({});
      setNotice({ ok: true, text: NOTHING_TO_SAVE });
      return;
    }
    const parsed = attendanceSettingsBodySchema.safeParse(body);
    const found: Partial<Record<Field, string>> = {};
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        const field = (Object.keys(FIELDS) as Field[]).find(
          (name) => FIELDS[name].body === issue.path[0],
        );
        if (field) found[field] ??= FIELDS[field].error;
      }
    }
    setErrors(found);
    if (!parsed.success) return;
    save.mutate({ body });
  });

  function describedBy(field: Field, ...others: (string | false)[]) {
    return (
      [...others, errors[field] ? `${field}-error` : false].filter(Boolean).join(' ') || undefined
    );
  }

  const numberField = (field: 'threshold' | 'minDays', label: string, hint: string) => (
    <div className="flex min-w-0 flex-col gap-1">
      <Label htmlFor={field}>{label}</Label>
      <Input
        id={field}
        type="number"
        inputMode="numeric"
        aria-invalid={errors[field] !== undefined}
        aria-describedby={describedBy(field, `${field}-hint`)}
        {...register(field)}
      />
      <p id={`${field}-hint`} className="text-sm text-muted-foreground">
        {hint}
      </p>
      {errors[field] && (
        <p id={`${field}-error`} className="text-sm font-medium text-danger">
          {errors[field]}
        </p>
      )}
    </div>
  );

  return (
    <form noValidate onSubmit={(event) => void submit(event)} className="flex flex-col gap-4">
      <fieldset disabled={save.isPending} className="flex min-w-0 flex-col gap-4">
        {numberField(
          'threshold',
          'Frequência mínima (%)',
          'Abaixo deste percentual o atleta aparece em destaque no relatório. De 1 a 100.',
        )}
        {numberField(
          'minDays',
          'Mínimo de dias esperados',
          'O destaque só vale a partir desta quantidade de dias esperados no mês. De 1 a 31.',
        )}
        <div className="flex min-w-0 flex-col gap-1">
          <Label htmlFor="email">E-mail de avisos da gestão</Label>
          <Input
            id="email"
            type="email"
            inputMode="email"
            autoComplete="off"
            aria-invalid={errors.email !== undefined}
            aria-describedby={describedBy('email', 'email-hint', noEmail && 'email-warning')}
            {...register('email')}
          />
          <p id="email-hint" className="text-sm text-muted-foreground">
            Recebe, no dia 6 de cada mês, o relatório de frequência do mês que fechou.
          </p>
          {noEmail && (
            <p
              id="email-warning"
              className="flex items-start gap-2 rounded-md border border-danger p-3 text-sm font-medium"
            >
              <TriangleAlert aria-hidden className="size-5 shrink-0 text-danger" />
              {NO_NOTICE_EMAIL_WARNING}
            </p>
          )}
          {errors.email && (
            <p id="email-error" className="text-sm font-medium text-danger">
              {errors.email}
            </p>
          )}
        </div>
      </fieldset>
      {notice &&
        (notice.ok ? <StatusNote>{notice.text}</StatusNote> : <FormError>{notice.text}</FormError>)}
      <Button type="submit" className="w-full sm:w-auto sm:self-start" disabled={save.isPending}>
        {save.isPending ? 'Salvando…' : 'Salvar'}
      </Button>
    </form>
  );
}

/**
 * Configurações → "Frequência e avisos" (M6-D23): the low-attendance threshold, the minimum
 * expected days and the notice email. Management and admin; the API checks every request.
 */
export function AttendanceSettingsPage() {
  const { actor, status } = useCurrentActor();
  const allowed = actor !== null && can(actor, 'settings.readAttendance');
  const query = useQuery({
    ...getApiSettingsAttendanceOptions(),
    enabled: allowed,
    retry: false,
    refetchOnMount: 'always',
  });

  let body;
  if (status === 'loading') body = <LoadingNote />;
  else if (!allowed) body = <p>{NO_ACCESS}</p>;
  else if (query.data === undefined) {
    body = query.isError ? (
      <RetryNote message={LOAD_ERROR} onRetry={() => void query.refetch()} />
    ) : (
      <LoadingNote />
    );
  } else body = <SettingsForm settings={query.data} />;

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-4">
      <Link
        to="/configuracoes"
        className="flex min-h-11 items-center gap-2 self-start text-sm font-medium text-primary underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      >
        <ArrowLeft aria-hidden="true" className="size-4" />
        Configurações
      </Link>
      <h1 className="text-2xl font-semibold">{TITLE}</h1>
      {body}
    </div>
  );
}
