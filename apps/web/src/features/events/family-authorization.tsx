import { getApiParticipationsByIdTravelAuthorizationsOptions } from '@escolinha/api-client';
import { travelAuthorizationStatusLabels } from '@escolinha/shared';
import { useQuery } from '@tanstack/react-query';
import { LoadingNote, RetryNote } from '@/features/groups/ui-parts';
import { AuthorizationUpload } from './authorization-upload';
import { AuthorizationVersions } from './authorization-versions';
import { AUTHORIZATION_ERROR } from './labels';

const TITLE = 'Autorização de viagem';

/**
 * One athlete's signed term on the event page (M7-D14). The server's `canUpload` decides who may
 * send it: never the athlete's own login (M7-D11).
 */
export function FamilyAuthorization({ participationId }: { participationId: string }) {
  const query = useQuery({
    ...getApiParticipationsByIdTravelAuthorizationsOptions({ path: { id: participationId } }),
    retry: false,
  });
  if (!query.data) {
    return query.isError ? (
      <RetryNote message={AUTHORIZATION_ERROR} onRetry={() => void query.refetch()} />
    ) : (
      <LoadingNote />
    );
  }
  const { required, status, overdue, canUpload, versions } = query.data;
  if (!required && versions.length === 0) return null;
  return (
    <section aria-label={TITLE} className="flex min-w-0 flex-col gap-2">
      <h2 className="font-semibold">{TITLE}</h2>
      <p className="text-sm">
        Situação: {travelAuthorizationStatusLabels[status]}
        {overdue && <span className="font-medium text-danger"> · Atrasada</span>}
      </p>
      {versions.length > 0 && <AuthorizationVersions versions={versions} />}
      <AuthorizationUpload
        participationId={participationId}
        canUpload={canUpload}
        label="Enviar autorização assinada"
      />
    </section>
  );
}
