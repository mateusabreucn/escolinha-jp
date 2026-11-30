import {
  getApiAthletesByIdHealthOptions,
  putApiAthletesByIdHealthMutation,
  type AthleteHealth,
  type PutApiAthletesByIdHealthData,
} from '@escolinha/api-client';
import { BLOOD_TYPES } from '@escolinha/shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/select';
import { messageForError } from '@/features/auth/api-error';
import { maskPhone } from '@/lib/masks';
import { useInvalidateAthletes } from './hooks';
import { ATHLETE_ERROR_CODES, GENERIC_ATHLETE_ERROR } from './labels';
import { FormField, TEXTAREA_CLASS, TabError, TabLoading } from './tab-states';

type BloodType = (typeof BLOOD_TYPES)[number];

const NO_CONTACT_HINT =
  'Informe o contato de emergência na aba Dados antes de salvar os dados de saúde.';

/** The "Saúde" tab: loaded from its own route, only after the tab is opened (M4-D15). */
export function HealthTab({ athleteId, canEdit }: { athleteId: string; canEdit: boolean }) {
  const health = useQuery({
    ...getApiAthletesByIdHealthOptions({ path: { id: athleteId } }),
    retry: false,
  });
  const [notice, setNotice] = useState<string | null>(null);

  if (health.isPending) return <TabLoading />;
  if (health.isError) {
    return (
      <TabError
        error={health.error}
        message="Não foi possível carregar os dados de saúde."
        onRetry={() => void health.refetch()}
      />
    );
  }
  return (
    <HealthForm
      // A refetch (after a save, or a change of the contact in "Dados") starts the form over.
      key={JSON.stringify(health.data)}
      athleteId={athleteId}
      stored={health.data}
      canEdit={canEdit}
      notice={notice}
      onSaved={() => setNotice('Dados de saúde salvos.')}
      onEdit={() => setNotice(null)}
    />
  );
}

function HealthForm({
  athleteId,
  stored,
  canEdit,
  notice,
  onSaved,
  onEdit,
}: {
  athleteId: string;
  stored: AthleteHealth;
  canEdit: boolean;
  notice: string | null;
  onSaved: () => void;
  onEdit: () => void;
}) {
  const invalidate = useInvalidateAthletes();
  const save = useMutation(putApiAthletesByIdHealthMutation());
  const [bloodType, setBloodType] = useState<BloodType | ''>(stored.bloodType ?? '');
  const [allergies, setAllergies] = useState(stored.allergies ?? '');
  const [medicalNotes, setMedicalNotes] = useState(stored.medicalNotes ?? '');

  // The contact is edited only in "Dados". The PUT replaces the whole tier, so the stored values
  // go back unchanged; the API requires them, so without them there is nothing valid to send.
  const contactName = stored.emergencyContactName;
  const contactPhone = stored.emergencyContactPhone;
  const hasContact = contactName !== null && contactName !== '' && contactPhone !== null;

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!hasContact) return;
    // The generated type drops `nullable` from enums; the API accepts null to clear the blood type.
    const body = {
      bloodType: bloodType === '' ? null : bloodType,
      allergies: allergies.trim() === '' ? null : allergies.trim(),
      medicalNotes: medicalNotes.trim() === '' ? null : medicalNotes.trim(),
      emergencyContactName: contactName,
      emergencyContactPhone: contactPhone,
    } as PutApiAthletesByIdHealthData['body'];
    save.mutate(
      { path: { id: athleteId }, body },
      {
        onSuccess: () => {
          onSaved();
          void invalidate();
        },
      },
    );
  }

  return (
    <form
      noValidate
      aria-label="Saúde"
      className="flex flex-col gap-4"
      onSubmit={submit}
      onChange={onEdit}
    >
      <FormField id="health-bloodType" label="Tipo sanguíneo">
        {(describedBy) => (
          <Select
            id="health-bloodType"
            value={bloodType}
            disabled={!canEdit}
            aria-describedby={describedBy}
            onChange={(event) => setBloodType(event.target.value as BloodType | '')}
          >
            <option value="">Não informado</option>
            {BLOOD_TYPES.map((type) => (
              <option key={type} value={type}>
                {type}
              </option>
            ))}
          </Select>
        )}
      </FormField>
      <FormField id="health-allergies" label="Alergias">
        {(describedBy) => (
          <textarea
            id="health-allergies"
            rows={3}
            maxLength={2000}
            value={allergies}
            disabled={!canEdit}
            aria-describedby={describedBy}
            className={TEXTAREA_CLASS}
            onChange={(event) => setAllergies(event.target.value)}
          />
        )}
      </FormField>
      <FormField id="health-medicalNotes" label="Observações médicas">
        {(describedBy) => (
          <textarea
            id="health-medicalNotes"
            rows={3}
            maxLength={2000}
            value={medicalNotes}
            disabled={!canEdit}
            aria-describedby={describedBy}
            className={TEXTAREA_CLASS}
            onChange={(event) => setMedicalNotes(event.target.value)}
          />
        )}
      </FormField>
      <section aria-labelledby="health-contact" className="flex flex-col gap-1">
        <h3 id="health-contact" className="text-sm font-medium">
          Contato de emergência
        </h3>
        {hasContact ? (
          <>
            <p className="break-words">{contactName}</p>
            <p>{maskPhone(contactPhone)}</p>
            <p className="text-sm text-muted-foreground">
              Para alterar o contato de emergência, use a aba Dados.
            </p>
          </>
        ) : (
          <p className="text-sm text-muted-foreground">{NO_CONTACT_HINT}</p>
        )}
      </section>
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
          <Button type="submit" disabled={save.isPending || !hasContact}>
            {save.isPending ? 'Salvando…' : 'Salvar saúde'}
          </Button>
        </div>
      )}
    </form>
  );
}
