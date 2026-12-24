import { useMemo } from 'react';
import { Link, Navigate } from 'react-router';
import { visibleNavItems } from '@/components/app-shell/nav-items';
import { NavShortcuts, RecentShortcuts } from '@/components/app-shell/nav-shortcuts';
import { Page } from '@/components/ui/page';
import { useCurrentActor } from '@/features/auth/use-current-actor';
import { HighlightsCard } from '@/features/feed/highlights-card';
import { LoadingNote } from '@/features/groups/ui-parts';
import { LowStockHomeCard } from '@/features/inventory/low-stock-home-card';
import { TodayCard } from '@/features/my-area/today-card';
import { myAreaPath, useActingContext } from '@/features/my-area/use-acting-context';
import { useEventNotices } from '@/features/my-area/use-event-notices';
import { recentAreas } from '@/features/preferences/recent-areas';
import { greetingText, visitGreeting } from './home-greeting';

export function HomePage() {
  const { actor, user } = useCurrentActor();
  const { entries, defaultAthleteId } = useActingContext();
  const notices = useEventNotices({ enabled: entries.length > 0, refetchOnMount: 'always' });
  const athletes = notices.data?.athletes ?? [];

  const userId = user?.id ?? null;
  const greeting = useMemo(() => visitGreeting(userId), [userId]);
  const title = greetingText(greeting, user?.fullName.trim().split(/\s+/)[0]);

  // Whoever only has derived access (no stored role) lives in their area; staff keep this home.
  // A family stays here on a day with events, to see the "Hoje" card (M7-D12).
  const familyArea =
    user !== null && user.roles.length === 0 && defaultAthleteId !== null
      ? myAreaPath(defaultAthleteId)
      : null;
  if (familyArea !== null) {
    if (notices.isLoading) {
      return (
        <Page title={title}>
          <LoadingNote />
        </Page>
      );
    }
    if (athletes.every((athlete) => athlete.today.length === 0)) {
      return <Navigate to={familyArea} replace />;
    }
  }

  const shortcuts = visibleNavItems(actor).filter((item) => item.to !== '/');

  return (
    <Page title={title}>
      <TodayCard athletes={athletes} />
      <RecentShortcuts items={userId === null ? [] : recentAreas(userId, shortcuts)} />
      <NavShortcuts items={shortcuts} />
      {familyArea !== null ? (
        <Link
          to={familyArea}
          className="flex min-h-11 items-center self-start text-sm font-medium text-link underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          Ir para Minha área
        </Link>
      ) : (
        <div className="grid items-start gap-4 xl:grid-cols-[repeat(auto-fit,minmax(24rem,1fr))]">
          <HighlightsCard />
          <LowStockHomeCard />
        </div>
      )}
    </Page>
  );
}
