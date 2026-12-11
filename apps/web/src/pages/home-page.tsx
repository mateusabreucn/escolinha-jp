import { Link, Navigate } from 'react-router';
import { ApiStatus } from '@/components/api-status/api-status';
import { Card, CardTitle } from '@/components/ui/card';
import { useCurrentActor } from '@/features/auth/use-current-actor';
import { CopyEnrollmentLink } from '@/features/enrollments/copy-enrollment-link';
import { HighlightsCard } from '@/features/feed/highlights-card';
import { LoadingNote } from '@/features/groups/ui-parts';
import { LowStockHomeCard } from '@/features/inventory/low-stock-home-card';
import { TodayCard } from '@/features/my-area/today-card';
import { myAreaPath, useActingContext } from '@/features/my-area/use-acting-context';
import { useEventNotices } from '@/features/my-area/use-event-notices';

export function HomePage() {
  const { user } = useCurrentActor();
  const { entries, defaultAthleteId } = useActingContext();
  const notices = useEventNotices({ enabled: entries.length > 0, refetchOnMount: 'always' });
  const athletes = notices.data?.athletes ?? [];

  // Whoever only has derived access (no stored role) lives in their area; staff keep this home.
  // A family stays here on a day with events, to see the "Hoje" card (M7-D12).
  if (user !== null && user.roles.length === 0 && defaultAthleteId !== null) {
    if (notices.isLoading) return <LoadingNote />;
    if (athletes.every((athlete) => athlete.today.length === 0)) {
      return <Navigate to={myAreaPath(defaultAthleteId)} replace />;
    }
    return (
      <div className="mx-auto flex max-w-2xl flex-col gap-4">
        <h1 className="text-2xl font-semibold">Início</h1>
        <TodayCard athletes={athletes} />
        <Link
          to={myAreaPath(defaultAthleteId)}
          className="flex min-h-11 items-center self-start text-sm font-medium text-primary underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          Ir para Minha área
        </Link>
      </div>
    );
  }

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-4">
      <h1 className="text-2xl font-semibold">Início</h1>
      <TodayCard athletes={athletes} />
      <HighlightsCard />
      <LowStockHomeCard />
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
