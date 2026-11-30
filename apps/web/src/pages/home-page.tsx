import { Navigate } from 'react-router';
import { ApiStatus } from '@/components/api-status/api-status';
import { Card, CardTitle } from '@/components/ui/card';
import { useCurrentActor } from '@/features/auth/use-current-actor';
import { CopyEnrollmentLink } from '@/features/enrollments/copy-enrollment-link';
import { myAreaPath, useActingContext } from '@/features/my-area/use-acting-context';

export function HomePage() {
  const { user } = useCurrentActor();
  const { defaultAthleteId } = useActingContext();

  // Whoever only has derived access (no stored role) lives in their area; staff keep this home.
  if (user !== null && user.roles.length === 0 && defaultAthleteId !== null) {
    return <Navigate to={myAreaPath(defaultAthleteId)} replace />;
  }

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-4">
      <h1 className="text-2xl font-semibold">Início</h1>
      <CopyEnrollmentLink />
      <Card>
        <CardTitle>Estado do sistema</CardTitle>
        <div className="mt-2">
          <ApiStatus />
        </div>
      </Card>
    </div>
  );
}
