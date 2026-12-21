import {
  getApiAthletesByIdCbatOptions,
  patchApiAthletesByIdCbatMutation,
  type AthleteCbat,
  type AthleteCbatResponse,
} from '@escolinha/api-client';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { DateField } from '@/components/ui/date-field';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { messageForError } from '@/features/auth/api-error';
import { formatDay } from '@/lib/format-day';
import { Detail, Details } from './details';
import { useInvalidateAthletes } from './hooks';
import { ATHLETE_ERROR_CODES, GENERIC_ATHLETE_ERROR } from './labels';

const LOAD_ERROR = 'Não foi possível carregar os dados da CBAt.';
const SUS_ERROR = 'O número do Cartão SUS deve ter 15 dígitos.';
const NUMBER_ERROR = 'Informe só números, com no máximo 12 dígitos.';

interface Values {
  number: string;
  validUntil: string;
  sus: string;
}

const toValues = (cbat: AthleteCbat): Values => ({
  number: cbat.cbatNumber ?? '',
  validUntil: cbat.cbatInscriptionValidUntil ?? '',
  sus: cbat.susCardNumber ?? '',
});

type Errors = Partial<Record<keyof Values, string>>;
type Body = {
  cbatNumber?: string | null;
  cbatInscriptionValidUntil?: string | null;
  susCardNumber?: string | null;
};

/** Only the fields that changed go; an emptied field goes as `null`, which clears it. */
function buildBody(values: Values, stored: Values): { body: Body; errors: Errors } {
  const body: Body = {};
  const errors: Errors = {};
  if (values.number.trim() !== stored.number) {
    const text = values.number.trim();
    if (text === '') body.cbatNumber = null;
    else if (/^\d{1,12}$/.test(text)) body.cbatNumber = text;
    else errors.number = NUMBER_ERROR;
  }
  if (values.validUntil !== stored.validUntil)
    body.cbatInscriptionValidUntil = values.validUntil || null;
  if (values.sus.trim() !== stored.sus) {
    // Spaces, dots and hyphens are how the card is printed; the API stores the 15 digits.
    const digits = values.sus.replace(/[\s.-]/g, '');
    if (digits === '') body.susCardNumber = null;
    else if (/^\d{15}$/.test(digits)) body.susCardNumber = digits;
    else errors.sus = SUS_ERROR;
  }
  return { body, errors };
}

function FieldError({ id, children }: { id: string; children: string | undefined }) {
  return children ? (
    <p id={id} className="text-sm font-medium text-danger">
      {children}
    </p>
  ) : null;
}

function CbatForm({ athleteId, cbat }: { athleteId: string; cbat: AthleteCbat }) {
  const invalidate = useInvalidateAthletes();
  const [stored, setStored] = useState(toValues(cbat));
  const [values, setValues] = useState(stored);
  const [errors, setErrors] = useState<Errors>({});
  const [notice, setNotice] = useState<string | null>(null);
  const save = useMutation({
    ...patchApiAthletesByIdCbatMutation(),
    onSuccess: () => void invalidate(),
  });
  const set = (field: keyof Values) => (event: { target: { value: string } }) =>
    setValues((current) => ({ ...current, [field]: event.target.value }));

  function submit(event: FormEvent) {
    event.preventDefault();
    setNotice(null);
    save.reset();
    const { body, errors: found } = buildBody(values, stored);
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    if (Object.keys(body).length === 0) {
      setNotice('Nenhuma alteração para salvar.');
      return;
    }
    save.mutate(
      { path: { id: athleteId }, body },
      {
        onSuccess: (updated) => {
          const next = toValues(updated);
          setStored(next);
          setValues(next);
          setNotice('Dados da CBAt salvos.');
        },
      },
    );
  }

  return (
    <form noValidate onSubmit={submit} className="flex flex-col gap-3">
      <fieldset className="flex min-w-0 flex-col gap-3">
        <legend className="mb-1 text-lg font-semibold">CBAt</legend>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="flex min-w-0 flex-col gap-1">
            <Label htmlFor="cbat-number">Nº de registro CBAt</Label>
            <Input
              id="cbat-number"
              inputMode="numeric"
              autoComplete="off"
              maxLength={12}
              value={values.number}
              aria-invalid={errors.number !== undefined}
              aria-describedby={errors.number ? 'cbat-number-error' : undefined}
              onChange={set('number')}
            />
            <FieldError id="cbat-number-error">{errors.number}</FieldError>
          </div>
          <div className="flex min-w-0 flex-col gap-1">
            <Label htmlFor="cbat-valid-until">Inscrição válida até</Label>
            <DateField
              id="cbat-valid-until"
              value={values.validUntil}
              onChange={set('validUntil')}
            />
          </div>
          <div className="flex min-w-0 flex-col gap-1">
            <Label htmlFor="cbat-sus">Cartão SUS</Label>
            <Input
              id="cbat-sus"
              inputMode="numeric"
              autoComplete="off"
              maxLength={19}
              value={values.sus}
              aria-invalid={errors.sus !== undefined}
              aria-describedby={errors.sus ? 'cbat-sus-error' : undefined}
              onChange={set('sus')}
            />
            <FieldError id="cbat-sus-error">{errors.sus}</FieldError>
          </div>
        </div>
        {save.isError && (
          <p role="alert" className="text-sm font-medium text-danger">
            {messageForError(save.error, ATHLETE_ERROR_CODES, GENERIC_ATHLETE_ERROR)}
          </p>
        )}
        {notice && (
          <p role="status" className="text-sm font-medium">
            {notice}
          </p>
        )}
        <div className="flex flex-col sm:flex-row">
          <Button type="submit" disabled={save.isPending}>
            {save.isPending ? 'Salvando…' : 'Salvar dados da CBAt'}
          </Button>
        </div>
      </fieldset>
    </form>
  );
}

function CbatReadOnly({ cbat }: { cbat: AthleteCbatResponse }) {
  return (
    <fieldset className="flex flex-col gap-3">
      <legend className="mb-1 text-lg font-semibold">CBAt</legend>
      <Details>
        <Detail term="Nº de registro CBAt">{cbat.cbatNumber}</Detail>
        <Detail term="Inscrição válida até">
          {cbat.cbatInscriptionValidUntil && formatDay(cbat.cbatInscriptionValidUntil)}
        </Detail>
        {cbat.view === 'full' && <Detail term="Cartão SUS">{cbat.susCardNumber}</Detail>}
      </Details>
    </fieldset>
  );
}

/**
 * The "CBAt" section of the profile's "Dados" tab (M7-D30): registration number, inscription
 * validity and the SUS card number. The API chooses the view: a coach of the athlete gets the
 * `coach` view, which has no SUS number, so there is nothing to hide here; the field is shown
 * only when the response carries it. `canEdit` only hides the form; the API checks the write.
 */
export function CbatSection({ athleteId, canEdit }: { athleteId: string; canEdit: boolean }) {
  const query = useQuery({
    ...getApiAthletesByIdCbatOptions({ path: { id: athleteId } }),
    retry: false,
  });

  if (query.isPending) {
    return (
      <p role="status" className="text-sm text-muted-foreground">
        Carregando…
      </p>
    );
  }
  if (query.isError) {
    return (
      <div role="alert" className="flex flex-col items-start gap-3">
        <p>{LOAD_ERROR}</p>
        <Button type="button" variant="secondary" onClick={() => void query.refetch()}>
          Tentar novamente
        </Button>
      </div>
    );
  }
  const cbat = query.data;
  if (canEdit && cbat.view === 'full') return <CbatForm athleteId={athleteId} cbat={cbat} />;
  return <CbatReadOnly cbat={cbat} />;
}
