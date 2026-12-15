import {
  getApiAthletesByIdSocioeconomicOptions,
  putApiAthletesByIdSocioeconomicMutation,
  type AthleteSocioeconomic,
} from '@escolinha/api-client';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { messageForError } from '@/features/auth/api-error';
import { useInvalidateAthletes } from './hooks';
import { ATHLETE_ERROR_CODES, GENERIC_ATHLETE_ERROR } from './labels';
import { FormField, TabError, TabLoading } from './tab-states';

const HOUSEHOLD_ERROR = 'Informe de 1 a 30 pessoas.';

const orNull = (value: string): string | null => (value.trim() === '' ? null : value.trim());

/** `null` for empty, the number for 1 to 30, `undefined` for anything else. */
function parseHousehold(value: string): number | null | undefined {
  const trimmed = value.trim();
  if (trimmed === '') return null;
  if (!/^\d+$/.test(trimmed)) return undefined;
  const size = Number(trimmed);
  return size >= 1 && size <= 30 ? size : undefined;
}

/** The "Socioeconômico" tab: its own route, loaded only after the tab is opened (M4-D15). */
export function SocioeconomicTab({ athleteId, canEdit }: { athleteId: string; canEdit: boolean }) {
  const data = useQuery({
    ...getApiAthletesByIdSocioeconomicOptions({ path: { id: athleteId } }),
    retry: false,
  });
  const [notice, setNotice] = useState<string | null>(null);

  if (data.isPending) return <TabLoading />;
  if (data.isError) {
    return (
      <TabError
        error={data.error}
        message="Não foi possível carregar os dados socioeconômicos."
        onRetry={() => void data.refetch()}
      />
    );
  }
  return (
    <SocioeconomicForm
      key={JSON.stringify(data.data)}
      athleteId={athleteId}
      stored={data.data}
      canEdit={canEdit}
      notice={notice}
      onSaved={() => setNotice('Dados socioeconômicos salvos.')}
      onEdit={() => setNotice(null)}
    />
  );
}

function SocioeconomicForm({
  athleteId,
  stored,
  canEdit,
  notice,
  onSaved,
  onEdit,
}: {
  athleteId: string;
  stored: AthleteSocioeconomic;
  canEdit: boolean;
  notice: string | null;
  onSaved: () => void;
  onEdit: () => void;
}) {
  const invalidate = useInvalidateAthletes();
  const save = useMutation({
    ...putApiAthletesByIdSocioeconomicMutation(),
    onSuccess: () => void invalidate(),
  });
  const [income, setIncome] = useState(stored.familyIncomeRange ?? '');
  const [household, setHousehold] = useState(
    stored.householdSize === null ? '' : String(stored.householdSize),
  );
  const [schoolType, setSchoolType] = useState(stored.schoolType ?? '');
  const [program, setProgram] = useState(
    stored.socialProgram === null ? '' : stored.socialProgram ? 'yes' : 'no',
  );
  const [householdError, setHouseholdError] = useState<string | undefined>();

  function submit(event: FormEvent) {
    event.preventDefault();
    const householdSize = parseHousehold(household);
    if (householdSize === undefined) {
      setHouseholdError(HOUSEHOLD_ERROR);
      return;
    }
    setHouseholdError(undefined);
    save.mutate(
      {
        path: { id: athleteId },
        body: {
          familyIncomeRange: orNull(income),
          householdSize,
          schoolType: orNull(schoolType),
          socialProgram: program === '' ? null : program === 'yes',
        },
      },
      {
        onSuccess: () => {
          onSaved();
        },
      },
    );
  }

  return (
    <form
      noValidate
      aria-label="Socioeconômico"
      className="flex flex-col gap-4"
      onSubmit={submit}
      onChange={onEdit}
    >
      <p className="text-sm text-muted-foreground">
        Nenhuma resposta é obrigatória. Estes dados ficam restritos à família e à gestão.
      </p>
      <FormField
        id="socio-income"
        label="Faixa de renda familiar"
        hint="Por exemplo: até 2 salários mínimos."
      >
        {(describedBy) => (
          <Input
            id="socio-income"
            maxLength={100}
            value={income}
            readOnly={!canEdit}
            aria-describedby={describedBy}
            onChange={(event) => setIncome(event.target.value)}
          />
        )}
      </FormField>
      <FormField id="socio-household" label="Pessoas na casa" error={householdError}>
        {(describedBy) => (
          <Input
            id="socio-household"
            inputMode="numeric"
            maxLength={2}
            value={household}
            readOnly={!canEdit}
            aria-invalid={householdError !== undefined}
            aria-describedby={describedBy}
            onChange={(event) => setHousehold(event.target.value)}
          />
        )}
      </FormField>
      <FormField
        id="socio-school"
        label="Tipo de escola"
        hint="Por exemplo: pública ou particular."
      >
        {(describedBy) => (
          <Input
            id="socio-school"
            maxLength={40}
            value={schoolType}
            readOnly={!canEdit}
            aria-describedby={describedBy}
            onChange={(event) => setSchoolType(event.target.value)}
          />
        )}
      </FormField>
      <FormField id="socio-program" label="Participa de programa social?">
        {(describedBy) => (
          <Select
            id="socio-program"
            value={program}
            disabled={!canEdit}
            aria-describedby={describedBy}
            onChange={(event) => setProgram(event.target.value)}
          >
            <option value="">Não informado</option>
            <option value="yes">Sim</option>
            <option value="no">Não</option>
          </Select>
        )}
      </FormField>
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
      {canEdit && (
        <div className="flex flex-col sm:flex-row">
          <Button type="submit" disabled={save.isPending}>
            {save.isPending ? 'Salvando…' : 'Salvar socioeconômico'}
          </Button>
        </div>
      )}
    </form>
  );
}
