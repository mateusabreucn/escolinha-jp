import type { EnrollmentOptions } from '@escolinha/api-client';
import { Controller, useFormContext } from 'react-hook-form';
import { TextField, useFieldError } from './fields';
import type { FormValues } from './form-values';

type ModalityOption = EnrollmentOptions['modalities'][number];

function ModalityCheckbox({
  id,
  name,
  checked,
  onChange,
}: {
  id: string;
  name: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label
      htmlFor={`modality-${id}`}
      className="flex min-h-11 cursor-pointer items-center gap-3 rounded-md border border-border px-3 text-sm"
    >
      <input
        id={`modality-${id}`}
        type="checkbox"
        checked={checked}
        className="size-5 shrink-0 accent-primary"
        onChange={(event) => onChange(event.target.checked)}
      />
      <span>{name}</span>
    </label>
  );
}

/** The modalities the family is interested in (from the API), then the sizes. */
export function ModalitiesSection({ modalities }: { modalities: readonly ModalityOption[] }) {
  const { control } = useFormContext<FormValues>();
  const error = useFieldError('modalityIds');

  return (
    <div className="flex flex-col gap-4">
      <Controller
        control={control}
        name="modalityIds"
        render={({ field }) => {
          const selected = field.value ?? [];
          const toggle = (id: string) => (checked: boolean) =>
            field.onChange(checked ? [...selected, id] : selected.filter((item) => item !== id));
          return (
            <div className="flex flex-col gap-4">
              <p className="text-sm text-muted-foreground">
                Marque as modalidades que o atleta quer praticar. Nenhuma é obrigatória.
              </p>
              {modalities.length === 0 && (
                <p className="text-sm text-muted-foreground">
                  A fundação ainda não cadastrou modalidades. Você pode continuar.
                </p>
              )}
              {modalities.map((modality) =>
                modality.children.length === 0 ? (
                  <ModalityCheckbox
                    key={modality.id}
                    id={modality.id}
                    name={modality.name}
                    checked={selected.includes(modality.id)}
                    onChange={toggle(modality.id)}
                  />
                ) : (
                  <fieldset key={modality.id} className="flex flex-col gap-2">
                    <legend className="mb-1 text-sm font-medium">{modality.name}</legend>
                    {modality.children.map((child) => (
                      <ModalityCheckbox
                        key={child.id}
                        id={child.id}
                        name={child.name}
                        checked={selected.includes(child.id)}
                        onChange={toggle(child.id)}
                      />
                    ))}
                  </fieldset>
                ),
              )}
            </div>
          );
        }}
      />
      {error && <p className="text-sm font-medium text-danger">{error}</p>}
      <TextField name="sizes.shirt" label="Tamanho da camiseta (opcional)" autoComplete="off" />
      <TextField name="sizes.shorts" label="Tamanho do short (opcional)" autoComplete="off" />
      <TextField
        name="sizes.shoe"
        label="Número do calçado (opcional)"
        inputMode="numeric"
        numeric
        autoComplete="off"
      />
    </div>
  );
}
