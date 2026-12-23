import { getApiAthletesByIdHealthOptions } from '@escolinha/api-client';
import { useQuery } from '@tanstack/react-query';
import { CallLink } from './call-link';
import { Detail, Details } from './details';
import { TabError, TabLoading } from './tab-states';

/**
 * "Saúde" in the coach profile: the same health tier everyone reads (M5-D1), read only: a
 * coach changes nothing, so there is no form. The emergency phone can be called. Loaded only after the tab is opened (M4-D15).
 */
export function CoachHealthTab({ athleteId }: { athleteId: string }) {
  const health = useQuery({
    ...getApiAthletesByIdHealthOptions({ path: { id: athleteId } }),
    retry: false,
  });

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
  const { bloodType, allergies, medicalNotes, emergencyContactName, emergencyContactPhone } =
    health.data;
  return (
    <Details>
      <Detail term="Tipo sanguíneo">{bloodType}</Detail>
      <Detail term="Alergias">{allergies}</Detail>
      <Detail term="Observações médicas">{medicalNotes}</Detail>
      <Detail term="Contato de emergência">{emergencyContactName}</Detail>
      <Detail term="Telefone de emergência">
        {emergencyContactPhone && (
          <span className="mt-1 flex">
            <CallLink
              digits={emergencyContactPhone}
              name={emergencyContactName ?? 'o contato de emergência'}
            />
          </span>
        )}
      </Detail>
    </Details>
  );
}
