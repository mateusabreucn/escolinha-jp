import { BLOOD_TYPES, SEXES, sexLabels } from '@escolinha/shared';
import { SelectField, TextField, type Option } from './fields';
import { maskCep, maskCpf, maskPhone } from '@/lib/masks';
import { stateOptions } from '@/lib/states';

/**
 * The form sections of M4 spec §4.1. Each one reads and writes the surrounding React Hook Form
 * context (`FormProvider`), so the public form shows them one per step and the panel's edit screen
 * (M4-9) can render the same ones inside its own form.
 */

const sexOptions: Option[] = SEXES.map((value) => ({ value, label: sexLabels[value] }));
const bloodTypeOptions: Option[] = BLOOD_TYPES.map((value) => ({ value, label: value }));

export function AthleteSection() {
  return (
    <div className="flex flex-col gap-4">
      <TextField name="athlete.fullName" label="Nome completo" autoComplete="name" />
      <TextField
        name="athlete.cpf"
        label="CPF"
        inputMode="numeric"
        autoComplete="off"
        mask={maskCpf}
      />
      <TextField name="athlete.rg" label="RG (opcional)" autoComplete="off" />
      <TextField
        name="athlete.birthDate"
        label="Data de nascimento"
        type="date"
        autoComplete="bday"
      />
      <SelectField name="athlete.sex" label="Sexo" options={sexOptions} />
      <TextField
        name="athlete.phone"
        label="Telefone"
        type="tel"
        inputMode="tel"
        autoComplete="tel"
        mask={maskPhone}
      />
      <TextField
        name="athlete.email"
        label="E-mail (opcional)"
        type="email"
        autoComplete="email"
        hint="Se informado, o atleta recebe o convite para entrar no sistema."
      />
    </div>
  );
}

export function AddressSection() {
  return (
    <div className="flex flex-col gap-4">
      <TextField
        name="address.zip"
        label="CEP"
        inputMode="numeric"
        autoComplete="postal-code"
        mask={maskCep}
      />
      <TextField name="address.street" label="Rua" autoComplete="address-line1" />
      <TextField name="address.number" label="Número" autoComplete="off" />
      <TextField
        name="address.complement"
        label="Complemento (opcional)"
        autoComplete="address-line2"
      />
      <TextField name="address.district" label="Bairro" autoComplete="off" />
      <TextField name="address.city" label="Cidade" autoComplete="address-level2" />
      <SelectField
        name="address.state"
        label="Estado (UF)"
        options={stateOptions}
        placeholder="Selecione"
      />
    </div>
  );
}

export function SchoolSection() {
  return (
    <div className="flex flex-col gap-4">
      <TextField name="school.name" label="Nome da escola (opcional)" autoComplete="off" />
      <TextField name="school.grade" label="Série ou ano (opcional)" autoComplete="off" />
    </div>
  );
}

export function HealthSection() {
  return (
    <div className="flex flex-col gap-4">
      <SelectField
        name="health.bloodType"
        label="Tipo sanguíneo (opcional)"
        options={bloodTypeOptions}
      />
      <TextField name="health.allergies" label="Alergias (opcional)" multiline />
      <TextField name="health.medicalNotes" label="Observações médicas (opcional)" multiline />
      <TextField
        name="emergencyContact.name"
        label="Nome do contato de emergência"
        autoComplete="off"
      />
      <TextField
        name="emergencyContact.phone"
        label="Telefone do contato de emergência"
        type="tel"
        inputMode="tel"
        autoComplete="off"
        mask={maskPhone}
      />
    </div>
  );
}

export function SocioeconomicSection() {
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted-foreground">
        Estas respostas ajudam a fundação a conhecer as famílias. Nenhuma é obrigatória.
      </p>
      <TextField
        name="socioeconomic.familyIncomeRange"
        label="Faixa de renda familiar (opcional)"
        hint="Por exemplo: até 2 salários mínimos."
        autoComplete="off"
      />
      <TextField
        name="socioeconomic.householdSize"
        label="Pessoas na casa (opcional)"
        inputMode="numeric"
        numeric
        autoComplete="off"
      />
      <TextField
        name="socioeconomic.schoolType"
        label="Tipo de escola (opcional)"
        hint="Por exemplo: pública ou particular."
        autoComplete="off"
      />
      <SelectField
        name="socioeconomic.socialProgram"
        label="Participa de programa social? (opcional)"
        options={[
          { value: 'yes', label: 'Sim' },
          { value: 'no', label: 'Não' },
        ]}
        toOption={(stored) => (stored === true ? 'yes' : stored === false ? 'no' : '')}
        fromOption={(option) => (option === '' ? undefined : option === 'yes')}
      />
    </div>
  );
}
