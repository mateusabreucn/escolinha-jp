import { Link, Navigate } from 'react-router';
import { visibleNavItems } from '@/components/app-shell/nav-items';
import { NavShortcuts } from '@/components/app-shell/nav-shortcuts';
import { PageHeader } from '@/components/ui/page-header';
import { useCurrentActor } from '@/features/auth/use-current-actor';
import { HighlightsCard } from '@/features/feed/highlights-card';
import { LoadingNote } from '@/features/groups/ui-parts';
import { LowStockHomeCard } from '@/features/inventory/low-stock-home-card';
import { TodayCard } from '@/features/my-area/today-card';
import { myAreaPath, useActingContext } from '@/features/my-area/use-acting-context';
import { useEventNotices } from '@/features/my-area/use-event-notices';

export function HomePage() {
  const { actor, user } = useCurrentActor();
  const { entries, defaultAthleteId } = useActingContext();
  const notices = useEventNotices({ enabled: entries.length > 0, refetchOnMount: 'always' });
  const athletes = notices.data?.athletes ?? [];

  // Whoever only has derived access (no stored role) lives in their area; staff keep this home.
  // A family stays here on a day with events, to see the "Hoje" card (M7-D12).
  const familyArea =
    user !== null && user.roles.length === 0 && defaultAthleteId !== null
      ? myAreaPath(defaultAthleteId)
      : null;
  if (familyArea !== null) {
    if (notices.isLoading) return <LoadingNote />;
    if (athletes.every((athlete) => athlete.today.length === 0)) {
      return <Navigate to={familyArea} replace />;
    }
  }

  const firstName = user?.fullName.trim().split(/\s+/)[0];
  const shortcuts = visibleNavItems(actor).filter((item) => item.to !== '/');

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-4">
      <PageHeader title={firstName ? `Olá, ${firstName}.` : 'Olá.'} />
      <TodayCard athletes={athletes} />
      <NavShortcuts items={shortcuts} />
      {familyArea !== null ? (
        <Link
          to={familyArea}
          className="flex min-h-11 items-center self-start text-sm font-medium text-primary underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          Ir para Minha área
        </Link>
      ) : (
        <>
          <HighlightsCard />
          <LowStockHomeCard />
        </>
      )}
    </div>
  );
}
