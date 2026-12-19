import {
  patchApiEnrollmentsByIdMutation,
  type CatalogModality,
  type EnrollmentFormData,
} from '@escolinha/api-client';
import type { EnrollmentForm } from '@escolinha/shared';
import { useMutation } from '@tanstack/react-query';
import { useMemo, type ReactNode } from 'react';
import { FormProvider, useForm, useWatch } from 'react-hook-form';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { messageForError } from '@/features/auth/api-error';
import {
  AddressSection,
  AthleteSection,
  HealthSection,
  SchoolSection,
  SocioeconomicSection,
} from '@/features/enrollment-form/athlete-sections';
import { ConsentsSection } from '@/features/enrollment-form/consents-section';
import { STEPS, type FormValues, type StepId } from '@/features/enrollment-form/form-values';
import { GuardiansSection } from '@/features/enrollment-form/guardians-section';
import { maskCep, maskCpf, maskPhone } from '@/lib/masks';
import { isMinorToday } from '@/features/enrollment-form/minor';
import { ModalitiesSection } from '@/features/enrollment-form/modalities-section';
import { enrollmentResolver } from '@/features/enrollment-form/resolver';
import { ENROLLMENT_ERROR_CODES, GENERIC_ENROLLMENT_ERROR } from './labels';
import { toModalityTree } from './use-modality-options';
import { useInvalidateEnrollments } from './use-invalidate-enrollments';

/** The stored snapshot as the form shows it: CPF, phone and CEP masked like the public form. */
export function toFormValues(data: EnrollmentFormData): FormValues {
  return {
    athlete: {
      ...data.athlete,
      cpf: maskCpf(data.athlete.cpf),
      phone: maskPhone(data.athlete.phone),
    },
    address: { ...data.address, zip: maskCep(data.address.zip) },
    school: data.school,
    health: data.health,
    emergencyContact: {
      ...data.emergencyContact,
      phone: maskPhone(data.emergencyContact.phone),
    },
    sizes: data.sizes,
    modalityIds: data.modalityIds,
    guardians: data.guardians.map((guardian) => ({
      ...guardian,
      cpf: maskCpf(guardian.cpf),
      phone: maskPhone(guardian.phone),
    })),
    socioeconomic: data.socioeconomic,
    // The API only stores a snapshot that has the agreement (or legacy consent) accepted.
    agreementAccepted: true,
  };
}

const EDIT_STEPS = STEPS.filter((step) => step.id !== 'documents' && step.id !== 'review');

function Section({ id, children }: { id: StepId; children: ReactNode }) {
  const title = STEPS.find((step) => step.id === id)?.title ?? id;
  return (
    <Card className="flex flex-col gap-4">
      <h2 className="text-xl font-semibold">{title}</h2>
      {children}
    </Card>
  );
}

/**
 * Management fixes typos in the snapshot while the enrollment is open (M4-D11). It is the public
 * form's own sections and its shared schema, all on one screen; the files are not editable.
 */
export function EnrollmentEditForm({
  enrollmentId,
  formData,
  modalities,
  onDone,
}: {
  enrollmentId: string;
  formData: EnrollmentFormData;
  modalities: readonly CatalogModality[];
  onDone: () => void;
}) {
  const invalidate = useInvalidateEnrollments();
  const resolver = useMemo(() => enrollmentResolver(() => 'review'), []);
  const form = useForm<FormValues, unknown, EnrollmentForm>({
    defaultValues: toFormValues(formData),
    resolver,
    mode: 'onSubmit',
  });
  const save = useMutation({
    ...patchApiEnrollmentsByIdMutation(),
    // Here and not on `mutate`: this runs even when the form was closed while saving.
    onSuccess: () => void invalidate(),
  });

  // Active modalities are offered; one the family already chose stays visible even if deactivated.
  const offered = useMemo(() => {
    const chosen = new Set(formData.modalityIds);
    return toModalityTree(modalities.filter((row) => row.active || chosen.has(row.id)));
  }, [modalities, formData.modalityIds]);

  const birthDate = useWatch({ control: form.control, name: 'athlete.birthDate' });
  const isMinor = isMinorToday(birthDate);

  const submit = form.handleSubmit((data) => {
    save.mutate({ path: { id: enrollmentId }, body: data }, { onSuccess: () => onDone() });
  });

  const sections: Partial<Record<StepId, ReactNode>> = {
    athlete: <AthleteSection />,
    address: <AddressSection />,
    school: <SchoolSection />,
    health: <HealthSection />,
    guardians: <GuardiansSection isMinor={isMinor} />,
    modalities: <ModalitiesSection modalities={offered} />,
    socioeconomic: <SocioeconomicSection />,
    consents: <ConsentsSection />,
  };

  return (
    <FormProvider {...form}>
      <form
        noValidate
        aria-label="Editar inscrição"
        onSubmit={(event) => void submit(event)}
        className="flex flex-col gap-4"
      >
        {EDIT_STEPS.map((step) => (
          <Section key={step.id} id={step.id}>
            {sections[step.id]}
          </Section>
        ))}
        {save.isError && (
          <p role="alert" className="text-sm font-medium text-danger">
            {messageForError(save.error, ENROLLMENT_ERROR_CODES, GENERIC_ENROLLMENT_ERROR)}
          </p>
        )}
        {form.formState.isSubmitted && !form.formState.isValid && (
          <p role="alert" className="text-sm font-medium text-danger">
            Alguns campos precisam de ajuste. Confira as mensagens em vermelho.
          </p>
        )}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button type="button" variant="secondary" onClick={onDone}>
            Cancelar
          </Button>
          <Button type="submit" disabled={save.isPending}>
            {save.isPending ? 'Salvando…' : 'Salvar alterações'}
          </Button>
        </div>
      </form>
    </FormProvider>
  );
}
