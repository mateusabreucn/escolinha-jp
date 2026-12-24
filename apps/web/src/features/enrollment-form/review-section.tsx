import type { EnrollmentOptions } from '@escolinha/api-client';
import { guardianRelationshipLabels, sexLabels } from '@escolinha/shared';
import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import type { AttachedFile } from './documents';
import { STEPS, type FormValues, type StepId } from './form-values';

const NOT_GIVEN = 'Não informado';

/** `1990-03-15` as `15/03/1990`, by splitting the text: no time zone can move the day. */
function formatDate(iso: string | undefined): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso ?? '');
  return match ? `${match[3]}/${match[2]}/${match[1]}` : NOT_GIVEN;
}

function text(value: string | number | undefined): string {
  const shown = value === undefined ? '' : String(value).trim();
  return shown === '' ? NOT_GIVEN : shown;
}

function yesNo(value: boolean | undefined): string {
  if (value === undefined) return NOT_GIVEN;
  return value ? 'Sim' : 'Não';
}

type Row = readonly [label: string, value: string];

function Block({
  title,
  step,
  rows,
  onEdit,
  children,
}: {
  title: string;
  step?: StepId;
  rows?: readonly Row[];
  onEdit?: (step: StepId) => void;
  children?: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-2 rounded-lg border border-border p-4">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-base font-semibold">{title}</h3>
        {step && onEdit && (
          <Button
            type="button"
            variant="secondary"
            aria-label={`Alterar ${title}`}
            onClick={() => onEdit(step)}
          >
            Alterar
          </Button>
        )}
      </div>
      {rows && (
        <dl className="grid grid-cols-1 gap-x-4 gap-y-2 text-sm sm:grid-cols-[minmax(0,12rem)_1fr]">
          {rows.map(([label, value]) => (
            <div key={label} className="contents">
              <dt className="text-muted-foreground">{label}</dt>
              <dd className="min-w-0 break-words font-medium">{value}</dd>
            </div>
          ))}
        </dl>
      )}
      {children}
    </section>
  );
}

interface ReviewSectionProps {
  className?: string;
  values: FormValues;
  options: EnrollmentOptions;
  /** The files the family picked. Left out when the files are listed elsewhere (the panel's detail). */
  attached?: readonly AttachedFile[];
  onEdit?: (step: StepId) => void;
}

const titleOf = (id: StepId) => STEPS.find((step) => step.id === id)?.title ?? id;

/** Everything the family typed, read-only, with a button back to each step. */
export function ReviewSection({
  values,
  options,
  attached,
  onEdit,
  className,
}: ReviewSectionProps) {
  const { athlete, address, school, health, emergencyContact, sizes, socioeconomic } = values;
  const guardians = values.guardians ?? [];
  const modalityNames = new Map(
    options.modalities.flatMap((modality) => [
      [modality.id, modality.name] as const,
      ...modality.children.map((child) => [child.id, child.name] as const),
    ]),
  );
  const chosen = (values.modalityIds ?? []).map((id) => modalityNames.get(id) ?? id);
  const typeNames = new Map(options.documentTypes.map((type) => [type.id, type.name]));

  return (
    <div className={cn('flex flex-col gap-4', className)}>
      <Block
        title={titleOf('athlete')}
        step="athlete"
        onEdit={onEdit}
        rows={[
          ['Nome', text(athlete?.fullName)],
          ['CPF', text(athlete?.cpf)],
          ['RG', text(athlete?.rg)],
          ['Data de nascimento', formatDate(athlete?.birthDate)],
          ['Sexo', athlete?.sex ? sexLabels[athlete.sex] : NOT_GIVEN],
          ['Telefone', text(athlete?.phone)],
          ['E-mail', text(athlete?.email)],
        ]}
      />
      <Block
        title={titleOf('address')}
        step="address"
        onEdit={onEdit}
        rows={[
          ['CEP', text(address?.zip)],
          ['Rua', text(address?.street)],
          ['Número', text(address?.number)],
          ['Complemento', text(address?.complement)],
          ['Bairro', text(address?.district)],
          ['Cidade', text(address?.city)],
          ['Estado', text(address?.state)],
        ]}
      />
      <Block
        title={titleOf('school')}
        step="school"
        onEdit={onEdit}
        rows={[
          ['Escola', text(school?.name)],
          ['Série ou ano', text(school?.grade)],
        ]}
      />
      <Block
        title={titleOf('health')}
        step="health"
        onEdit={onEdit}
        rows={[
          ['Tipo sanguíneo', text(health?.bloodType)],
          ['Alergias', text(health?.allergies)],
          ['Observações médicas', text(health?.medicalNotes)],
          ['Contato de emergência', text(emergencyContact?.name)],
          ['Telefone do contato', text(emergencyContact?.phone)],
        ]}
      />
      <Block title={titleOf('guardians')} step="guardians" onEdit={onEdit}>
        {guardians.length === 0 && <p className="text-sm font-medium">Nenhum responsável</p>}
        {guardians.map((guardian, index) => (
          <fieldset key={index} className="flex flex-col gap-2 border-t border-border pt-2">
            <legend className="text-sm font-semibold">{`Responsável ${index + 1}`}</legend>
            <dl className="grid grid-cols-1 gap-x-4 gap-y-2 text-sm sm:grid-cols-[minmax(0,12rem)_1fr]">
              {(
                [
                  ['Nome', text(guardian.fullName)],
                  ['CPF', text(guardian.cpf)],
                  [
                    'Parentesco',
                    guardian.relationship
                      ? guardianRelationshipLabels[guardian.relationship]
                      : NOT_GIVEN,
                  ],
                  ['Telefone', text(guardian.phone)],
                  ['E-mail', text(guardian.email)],
                ] satisfies Row[]
              ).map(([label, value]) => (
                <div key={label} className="contents">
                  <dt className="text-muted-foreground">{label}</dt>
                  <dd className="min-w-0 break-words font-medium">{value}</dd>
                </div>
              ))}
            </dl>
          </fieldset>
        ))}
      </Block>
      <Block
        title={titleOf('modalities')}
        step="modalities"
        onEdit={onEdit}
        rows={[
          ['Modalidades', chosen.length > 0 ? chosen.join(', ') : NOT_GIVEN],
          ['Camiseta', text(sizes?.shirt)],
          ['Short', text(sizes?.shorts)],
          ['Calçado', text(sizes?.shoe)],
        ]}
      />
      <Block
        title={titleOf('socioeconomic')}
        step="socioeconomic"
        onEdit={onEdit}
        rows={[
          ['Faixa de renda familiar', text(socioeconomic?.familyIncomeRange)],
          ['Pessoas na casa', text(socioeconomic?.householdSize)],
          ['Tipo de escola', text(socioeconomic?.schoolType)],
          ['Programa social', yesNo(socioeconomic?.socialProgram)],
        ]}
      />
      <Block
        title={titleOf('consents')}
        step="consents"
        onEdit={onEdit}
        rows={[['Termos e política de privacidade', yesNo(values.agreementAccepted === true)]]}
      />
      {attached && (
        <Block title={titleOf('documents')} step="documents" onEdit={onEdit}>
          {attached.length === 0 ? (
            <p className="text-sm font-medium">Nenhum arquivo</p>
          ) : (
            <ul className="flex flex-col gap-1 text-sm">
              {attached.map((item) => (
                <li key={item.id} className="min-w-0 break-words">
                  <span className="font-medium">{item.file.name}</span>{' '}
                  <span className="text-muted-foreground">
                    ({typeNames.get(item.documentTypeId) ?? 'Documento'})
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Block>
      )}
    </div>
  );
}
