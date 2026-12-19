import {
  GUARDIAN_RELATIONSHIPS,
  MAX_ENROLLMENT_GUARDIANS,
  guardianRelationshipLabels,
} from '@escolinha/shared';
import { Plus, Trash2 } from 'lucide-react';
import { useFieldArray, useFormContext } from 'react-hook-form';
import { Button } from '@/components/ui/button';
import { SelectField, TextField, useFieldError, type Option } from './fields';
import { blankGuardian, type FormValues } from './form-values';
import { maskCpf, maskPhone } from '@/lib/masks';

const relationshipOptions: Option[] = GUARDIAN_RELATIONSHIPS.map((value) => ({
  value,
  label: guardianRelationshipLabels[value],
}));

/** Up to three guardians. A minor needs at least one; the first one is the primary guardian. */
export function GuardiansSection({ isMinor }: { isMinor: boolean }) {
  const { control } = useFormContext<FormValues>();
  const { fields, append, remove } = useFieldArray({ control, name: 'guardians' });
  const rootError = useFieldError('guardians');

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted-foreground">
        {isMinor
          ? 'Como o atleta é menor de 18 anos, informe pelo menos um responsável. O primeiro será o responsável principal.'
          : 'Para atletas maiores de 18 anos, informar responsáveis é opcional.'}
      </p>
      {fields.map((item, index) => (
        <fieldset key={item.id} className="flex flex-col gap-4 rounded-lg border border-border p-4">
          <legend className="px-1 text-base font-semibold">{`Responsável ${index + 1}`}</legend>
          <TextField
            name={`guardians.${index}.fullName`}
            label="Nome do responsável"
            autoComplete="off"
          />
          <TextField
            name={`guardians.${index}.cpf`}
            label="CPF do responsável"
            inputMode="numeric"
            autoComplete="off"
            mask={maskCpf}
          />
          <SelectField
            name={`guardians.${index}.relationship`}
            label="Parentesco"
            options={relationshipOptions}
          />
          <TextField
            name={`guardians.${index}.phone`}
            label="Telefone do responsável"
            type="tel"
            inputMode="tel"
            autoComplete="off"
            mask={maskPhone}
          />
          <TextField
            name={`guardians.${index}.email`}
            label="E-mail do responsável (opcional)"
            type="email"
            autoComplete="off"
            hint="Se informado, o responsável recebe o convite para entrar no sistema."
          />
          <Button
            type="button"
            variant="secondary"
            aria-label={`Remover responsável ${index + 1}`}
            onClick={() => remove(index)}
          >
            <Trash2 aria-hidden className="size-4" />
            Remover
          </Button>
        </fieldset>
      ))}
      {rootError && (
        <p id="field-guardians-error" className="text-sm font-medium text-danger">
          {rootError}
        </p>
      )}
      {fields.length < MAX_ENROLLMENT_GUARDIANS ? (
        <Button type="button" variant="secondary" onClick={() => append(blankGuardian())}>
          <Plus aria-hidden className="size-4" />
          Adicionar responsável
        </Button>
      ) : (
        <p className="text-sm text-muted-foreground">
          Você já informou {MAX_ENROLLMENT_GUARDIANS} responsáveis, o máximo permitido.
        </p>
      )}
    </div>
  );
}
