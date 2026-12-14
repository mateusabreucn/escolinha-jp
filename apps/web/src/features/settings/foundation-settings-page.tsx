import {
  getApiPublicSiteQueryKey,
  getApiSettingsFoundationOptions,
  getApiSettingsFoundationQueryKey,
  getApiSiteSettingsQueryKey,
  patchApiSettingsFoundationMutation,
  type FoundationSettings,
} from '@escolinha/api-client';
import { can } from '@escolinha/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft } from 'lucide-react';
import { useId, useMemo, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { readApiError } from '@/features/auth/api-error';
import { useCurrentActor } from '@/features/auth/use-current-actor';
import { FormError, LoadingNote, RetryNote, StatusNote } from '@/features/groups/ui-parts';
import { UnsavedChangesDialog, useUnsavedChangesGuard } from '@/features/site/unsaved-changes';
import { maskPhone } from '@/lib/masks';
import { NO_ACCESS } from './labels';

const TITLE = 'Dados da fundação';
const SITE_UPDATE_NOTE = 'Depois de salvar, o site é atualizado em alguns segundos.';
const SAVED = 'Salvo.';
const EMPTY_NOTICE =
  'Os dados da fundação ainda não foram preenchidos. Informe ao menos o nome e salve para exibi-los no site.';
const LOAD_ERROR = 'Não foi possível carregar os dados da fundação.';
const SAVE_ERROR = 'Não foi possível salvar os dados da fundação. Tente novamente.';
const FORBIDDEN = 'Você não tem permissão para fazer isto.';
const VALIDATION_FALLBACK = 'Verifique os campos informados.';

const LIMITS = {
  name: 120,
  address: 300,
  phone: 30,
  email: 120,
} as const;

const TEXTAREA_CLASS =
  'min-h-20 w-full rounded-md border border-border bg-background px-3 py-2 text-base focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-50';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

interface FoundationValues {
  name: string;
  address: string;
  phone: string;
  email: string;
}

type FieldName = keyof FoundationValues;
type FieldProblems = Partial<Record<FieldName | 'form', string>>;

const clean = (value: string): string | null => {
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
};

function toValues(settings: FoundationSettings): FoundationValues {
  return {
    name: settings.name ?? '',
    address: settings.address ?? '',
    phone: settings.phone ? maskPhone(settings.phone) : '',
    email: settings.email ?? '',
  };
}

function isEmptyValues(values: FoundationValues): boolean {
  return (
    values.name.trim() === '' &&
    values.address.trim() === '' &&
    values.phone.trim() === '' &&
    values.email.trim() === ''
  );
}

function validateFoundation(values: FoundationValues): FieldProblems {
  const problems: FieldProblems = {};
  const name = values.name.trim();
  if (name === '') {
    problems.name = 'Informe o nome da fundação.';
  } else if (name.length > LIMITS.name) {
    problems.name = `Use no máximo ${LIMITS.name} caracteres.`;
  }

  const address = values.address.trim();
  if (address.length > LIMITS.address) {
    problems.address = `Use no máximo ${LIMITS.address} caracteres.`;
  }

  const phone = values.phone.trim();
  if (phone !== '') {
    const digits = phone.replace(/\D/g, '');
    if (phone.length > LIMITS.phone) {
      problems.phone = `Use no máximo ${LIMITS.phone} caracteres.`;
    } else if (digits.length !== 10 && digits.length !== 11) {
      problems.phone = 'Telefone inválido. Use DDD e número.';
    }
  }

  const email = values.email.trim();
  if (email !== '') {
    if (email.length > LIMITS.email) {
      problems.email = `Use no máximo ${LIMITS.email} caracteres.`;
    } else if (!EMAIL_PATTERN.test(email)) {
      problems.email = 'Informe um e-mail válido.';
    }
  }

  return problems;
}

function mapServerError(error: unknown, changedFields: FieldName[]): FieldProblems {
  const apiError = readApiError(error);
  if (!apiError) return { form: SAVE_ERROR };
  if (apiError.code === 'forbidden') return { form: FORBIDDEN };
  if (apiError.code === 'validation_failed') {
    const message = apiError.message.trim() || VALIDATION_FALLBACK;
    const lower = message.toLowerCase();
    if (lower.includes('e-mail') || lower.includes('email')) return { email: message };
    if (lower.includes('telefone')) return { phone: message };
    if (lower.includes('endereço') || lower.includes('endereco')) return { address: message };
    if (lower.includes('nome')) return { name: message };
    if (changedFields.length === 1 && changedFields[0]) {
      return { [changedFields[0]]: message };
    }
    return { form: message };
  }
  return { form: SAVE_ERROR };
}

function LengthCounter({ value, max }: { value: string; max: number }) {
  return (
    <span className="text-xs text-muted-foreground tabular-nums">
      {value.length} / {max}
    </span>
  );
}

function FieldError({ id, children }: { id: string; children: string }) {
  return (
    <p id={id} role="alert" className="text-sm font-medium text-danger">
      {children}
    </p>
  );
}

function FoundationForm({
  settings,
  canUpdate,
}: {
  settings: FoundationSettings;
  canUpdate: boolean;
}) {
  const id = useId();
  const queryClient = useQueryClient();
  const [baseline, setBaseline] = useState<FoundationValues>(() => toValues(settings));
  const [values, setValues] = useState<FoundationValues>(baseline);
  const [problems, setProblems] = useState<FieldProblems>({});
  const [saved, setSaved] = useState(false);

  const isDirty = useMemo(
    () =>
      values.name !== baseline.name ||
      values.address !== baseline.address ||
      values.phone !== baseline.phone ||
      values.email !== baseline.email,
    [baseline, values],
  );
  const blocker = useUnsavedChangesGuard(isDirty);

  const save = useMutation({
    ...patchApiSettingsFoundationMutation(),
    onSuccess: (updated) => {
      const synced = toValues(updated);
      setBaseline(synced);
      setValues(synced);
      setProblems({});
      setSaved(true);
      queryClient.setQueryData(getApiSettingsFoundationQueryKey(), updated);
      void queryClient.invalidateQueries({ queryKey: getApiSettingsFoundationQueryKey() });
      void queryClient.invalidateQueries({ queryKey: getApiSiteSettingsQueryKey() });
      void queryClient.invalidateQueries({ queryKey: getApiPublicSiteQueryKey() });
    },
    onError: (error) => {
      const changed = (['name', 'address', 'phone', 'email'] as FieldName[]).filter(
        (field) => values[field] !== baseline[field],
      );
      setProblems(mapServerError(error, changed));
    },
  });

  function updateField(field: FieldName, next: string) {
    setSaved(false);
    setValues((current) => ({ ...current, [field]: next }));
    if (problems[field] || problems.form) {
      setProblems((current) => ({ ...current, [field]: undefined, form: undefined }));
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!canUpdate) return;
    setSaved(false);
    const found = validateFoundation(values);
    setProblems(found);
    if (Object.keys(found).length > 0) return;

    save.reset();
    save.mutate({
      body: {
        name: values.name.trim(),
        address: clean(values.address),
        phone: clean(values.phone),
        email: clean(values.email),
      },
    });
  }

  const disabled = !canUpdate || save.isPending;

  return (
    <>
      <form noValidate onSubmit={submit} className="flex flex-col gap-4">
        {isEmptyValues(baseline) && (
          <p
            role="status"
            className="rounded-md border border-border bg-muted p-3 text-sm text-foreground"
          >
            {EMPTY_NOTICE}
          </p>
        )}

        <fieldset disabled={disabled} className="flex min-w-0 flex-col gap-4">
          <div className="flex min-w-0 flex-col gap-1">
            <div className="flex items-center justify-between gap-2">
              <Label htmlFor={`${id}-name`}>Nome</Label>
              <LengthCounter value={values.name} max={LIMITS.name} />
            </div>
            <Input
              id={`${id}-name`}
              required
              autoComplete="organization"
              maxLength={LIMITS.name}
              value={values.name}
              aria-invalid={problems.name ? true : undefined}
              aria-describedby={problems.name ? `${id}-name-error` : undefined}
              onChange={(event) => updateField('name', event.target.value)}
            />
            {problems.name && <FieldError id={`${id}-name-error`}>{problems.name}</FieldError>}
          </div>

          <div className="flex min-w-0 flex-col gap-1">
            <div className="flex items-center justify-between gap-2">
              <Label htmlFor={`${id}-address`}>Endereço</Label>
              <LengthCounter value={values.address} max={LIMITS.address} />
            </div>
            <textarea
              id={`${id}-address`}
              rows={3}
              autoComplete="street-address"
              maxLength={LIMITS.address}
              value={values.address}
              aria-invalid={problems.address ? true : undefined}
              aria-describedby={problems.address ? `${id}-address-error` : undefined}
              className={TEXTAREA_CLASS}
              onChange={(event) => updateField('address', event.target.value)}
            />
            {problems.address && (
              <FieldError id={`${id}-address-error`}>{problems.address}</FieldError>
            )}
          </div>

          <div className="flex min-w-0 flex-col gap-1">
            <div className="flex items-center justify-between gap-2">
              <Label htmlFor={`${id}-phone`}>Telefone</Label>
              <LengthCounter value={values.phone} max={LIMITS.phone} />
            </div>
            <Input
              id={`${id}-phone`}
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              maxLength={LIMITS.phone}
              placeholder="(64) 99999-0000"
              value={values.phone}
              aria-invalid={problems.phone ? true : undefined}
              aria-describedby={problems.phone ? `${id}-phone-error` : undefined}
              onChange={(event) => updateField('phone', maskPhone(event.target.value))}
            />
            {problems.phone && <FieldError id={`${id}-phone-error`}>{problems.phone}</FieldError>}
          </div>

          <div className="flex min-w-0 flex-col gap-1">
            <div className="flex items-center justify-between gap-2">
              <Label htmlFor={`${id}-email`}>E-mail</Label>
              <LengthCounter value={values.email} max={LIMITS.email} />
            </div>
            <Input
              id={`${id}-email`}
              type="email"
              inputMode="email"
              autoComplete="email"
              maxLength={LIMITS.email}
              placeholder="contato@escolinhajp.org.br"
              value={values.email}
              aria-invalid={problems.email ? true : undefined}
              aria-describedby={problems.email ? `${id}-email-error` : undefined}
              onChange={(event) => updateField('email', event.target.value)}
            />
            {problems.email && <FieldError id={`${id}-email-error`}>{problems.email}</FieldError>}
          </div>
        </fieldset>

        {problems.form && <FormError>{problems.form}</FormError>}
        {saved && <StatusNote>{SAVED}</StatusNote>}

        {canUpdate && (
          <Button
            type="submit"
            className="w-full sm:w-auto sm:self-start"
            disabled={save.isPending}
          >
            {save.isPending ? 'Salvando…' : 'Salvar'}
          </Button>
        )}
      </form>

      <UnsavedChangesDialog blocker={blocker} />
    </>
  );
}

/**
 * Configurações → "Dados da fundação" (M9-D4/D11, DEV-313): public name, address, phone and
 * e-mail shown on the site. Management and admin; the API checks every request.
 */
export function FoundationSettingsPage() {
  const { actor, status } = useCurrentActor();
  const allowed = actor !== null && can(actor, 'settings.readFoundation');
  const canUpdate = actor !== null && can(actor, 'settings.updateFoundation');
  const query = useQuery({
    ...getApiSettingsFoundationOptions(),
    enabled: allowed,
    retry: false,
    refetchOnMount: 'always',
  });

  let body;
  if (status === 'loading') body = <LoadingNote />;
  else if (!allowed) body = <p>{NO_ACCESS}</p>;
  else if (query.data === undefined) {
    if (query.isError) {
      const forbidden = readApiError(query.error)?.code === 'forbidden';
      body = forbidden ? (
        <p>{NO_ACCESS}</p>
      ) : (
        <RetryNote message={LOAD_ERROR} onRetry={() => void query.refetch()} />
      );
    } else {
      body = <LoadingNote />;
    }
  } else {
    body = <FoundationForm settings={query.data} canUpdate={canUpdate} />;
  }

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-4">
      <Link
        to="/configuracoes"
        className="flex min-h-11 items-center gap-2 self-start text-sm font-medium text-primary underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      >
        <ArrowLeft aria-hidden="true" className="size-4" />
        Configurações
      </Link>
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold">{TITLE}</h1>
        {allowed && <p className="text-sm text-muted-foreground">{SITE_UPDATE_NOTE}</p>}
      </div>
      {body}
    </div>
  );
}
