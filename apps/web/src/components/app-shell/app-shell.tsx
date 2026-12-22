import { getApiSettingsFoundationOptions, postApiAuthLogoutMutation } from '@escolinha/api-client';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Ellipsis, LogOut, UserRound } from 'lucide-react';
import { can } from '@escolinha/shared';
import { useEffect, useState, type ReactNode } from 'react';
import { Link, NavLink, useNavigate } from 'react-router';
import { NewsBadge, newCommentsLabel } from '@/components/news-badge';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { toast } from '@/components/ui/sonner';
import { signOutWarning } from '@/features/attendance/labels';
import { forgetSignedOutUser } from '@/features/attendance/offline-db';
import { PendingMarksBanner } from '@/features/attendance/pending-banner';
import { pendingJustificationsLabel } from '@/features/attendance/report-labels';
import { useDecidableJustifications } from '@/features/attendance/use-pending-justifications';
import { useWeekNews } from './use-week-news';
import { useAttendanceSync } from '@/features/attendance/use-attendance-sync';
import { useQueuedMarks } from '@/features/attendance/use-offline-queue';
import { readApiError } from '@/features/auth/api-error';
import { useCurrentActor } from '@/features/auth/use-current-actor';
import { authorizationsToReviewLabel } from '@/features/events/labels';
import { useAuthorizationsToReview } from '@/features/events/use-authorizations-to-review';
import { unreadPostsLabel } from '@/features/feed/labels';
import { useUnreadPosts } from '@/features/feed/use-unread-posts';
import { lowStockBadgeLabel } from '@/features/inventory/labels';
import { useLowStockCount } from '@/features/inventory/use-low-stock-count';
import { ContextSwitcher } from '@/features/my-area/context-switcher';
import { cn } from '@/lib/utils';
import { visibleNavItems, type NavBadge, type NavItem } from './nav-items';

// A `ghost` button on the indigo header: white text, the deep blue on hover, a yellow focus ring.
const headerActionClass =
  'text-primary-foreground hover:bg-surface-inverse focus-visible:outline-accent';

// The active entry: full-strength indigo on yellow, semibold, and a slightly larger icon.
const activeLinkClass = 'bg-accent font-semibold text-accent-foreground';

const navIconClass = (active: boolean) => (active ? 'size-5.5' : 'size-5');

const linkClass = cn(
  'flex min-h-11 items-center gap-2 rounded-md px-3 text-base font-medium text-muted-foreground md:min-h-control md:text-sm',
  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
);

/** The bottom bar holds at most five entries; past that, four stay and "Mais" opens the rest. */
const BOTTOM_LIMIT = 5;

// Icon above the label so four or five items fit in 360 px; a two-word label wraps, centred.
const bottomItemClass = cn(
  linkClass,
  'relative min-w-0 flex-1 flex-col justify-center gap-0.5 rounded-none px-1 text-center text-xs md:text-xs',
);

// On the bottom bar the count sits over the icon; in a list it goes to the end of the line.
const bottomBadgeClass = 'absolute left-1/2 top-1 ml-1';

/** What each kind of badge counts, and how a screen reader says it. */
interface NavCounts {
  unreadComments: number;
  /** The week "Minha semana" opens on: the first one with news, none for the current week. */
  firstNewsWeek: string | null;
  pendingJustifications: number;
  authorizationsToReview: number;
  unreadPosts: number;
  lowStock: number;
}

const badgeLabels: Record<NavBadge, (count: number) => string> = {
  unreadComments: newCommentsLabel,
  pendingJustifications: pendingJustificationsLabel,
  authorizationsToReview: authorizationsToReviewLabel,
  unreadPosts: unreadPostsLabel,
  lowStock: lowStockBadgeLabel,
};

/** Where an entry leads: "Minha semana" with news opens on the week of the first of them. */
function hrefOf({ to, badge }: NavItem, counts: NavCounts) {
  const week = counts.firstNewsWeek;
  return badge === 'unreadComments' && counts.unreadComments > 0 && week !== null
    ? `${to}?week=${week}`
    : to;
}

/** The count of the badges of `kinds`, added up, with every non-zero one named. */
function CountBadge({
  kinds,
  counts,
  className,
}: {
  kinds: readonly NavBadge[];
  counts: NavCounts;
  className: string;
}) {
  const named = kinds.filter((kind) => counts[kind] > 0);
  return (
    <NewsBadge
      count={named.reduce((sum, kind) => sum + counts[kind], 0)}
      label={named.map((kind) => badgeLabels[kind](counts[kind])).join(', ')}
      className={className}
    />
  );
}

function NavigationLinks({
  items,
  orientation,
  counts,
}: {
  items: NavItem[];
  orientation: 'bottom' | 'side';
  counts: NavCounts;
}) {
  return items.map((item) => {
    const { label, to, icon: Icon, badge } = item;
    return (
      <NavLink
        key={to}
        to={hrefOf(item, counts)}
        className={({ isActive }) =>
          orientation === 'side'
            ? cn(linkClass, isActive ? activeLinkClass : 'hover:bg-muted hover:text-foreground')
            : cn(
                bottomItemClass,
                // Active state on mobile: weight and a yellow bar, never colour alone.
                isActive &&
                  'font-semibold text-primary before:absolute before:inset-x-4 before:top-0 before:h-[3px] before:rounded-b-full before:bg-accent',
              )
        }
      >
        {({ isActive }) => (
          <>
            <Icon aria-hidden className={navIconClass(isActive && orientation === 'side')} />
            {label}
            {badge && (
              <CountBadge
                kinds={[badge]}
                counts={counts}
                className={orientation === 'side' ? 'ml-auto' : bottomBadgeClass}
              />
            )}
          </>
        )}
      </NavLink>
    );
  });
}

function MoreMenu({ items, counts }: { items: NavItem[]; counts: NavCounts }) {
  const [open, setOpen] = useState(false);
  // "Mais" shows the counts too of the entries that are behind it.
  const hidden = items.flatMap((item) => (item.badge ? [item.badge] : []));
  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        className={bottomItemClass}
        onClick={() => setOpen(true)}
      >
        <Ellipsis aria-hidden className="size-5" />
        Mais
        <CountBadge kinds={hidden} counts={counts} className={bottomBadgeClass} />
      </button>
      {open && (
        <Dialog title="Mais opções" onClose={() => setOpen(false)}>
          <nav aria-label="Mais opções" className="flex flex-col gap-1">
            {items.map((item) => {
              const { label, to, icon: Icon, badge } = item;
              return (
                <NavLink
                  key={to}
                  to={hrefOf(item, counts)}
                  onClick={() => setOpen(false)}
                  className={({ isActive }) =>
                    cn(
                      linkClass,
                      isActive ? activeLinkClass : 'hover:bg-muted hover:text-foreground',
                    )
                  }
                >
                  {({ isActive }) => (
                    <>
                      <Icon aria-hidden className={navIconClass(isActive)} />
                      {label}
                      {badge && <CountBadge kinds={[badge]} counts={counts} className="ml-auto" />}
                    </>
                  )}
                </NavLink>
              );
            })}
          </nav>
        </Dialog>
      )}
    </>
  );
}

function Navigation({
  orientation,
  items,
  counts,
}: {
  orientation: 'bottom' | 'side';
  items: NavItem[];
  counts: NavCounts;
}) {
  const overflow = orientation === 'bottom' && items.length > BOTTOM_LIMIT;
  return (
    <nav
      aria-label="Navegação principal"
      className={cn(
        orientation === 'bottom'
          ? 'fixed inset-x-0 bottom-0 z-10 flex justify-around border-t border-border bg-background pb-[env(safe-area-inset-bottom)] md:hidden'
          : 'hidden w-56 shrink-0 flex-col gap-1 border-r border-border p-3 md:flex',
      )}
    >
      <NavigationLinks
        items={overflow ? items.slice(0, BOTTOM_LIMIT - 1) : items}
        orientation={orientation}
        counts={counts}
      />
      {overflow && <MoreMenu items={items.slice(BOTTOM_LIMIT - 1)} counts={counts} />}
    </nav>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  // The toasts sit above the tab bar only while it is on screen (see `--toast-bottom` in index.css).
  useEffect(() => {
    document.documentElement.dataset.tabBar = '';
    return () => {
      delete document.documentElement.dataset.tabBar;
    };
  }, []);
  const { actor, user, offline } = useCurrentActor();
  const items = visibleNavItems(actor);
  const weekNews = useWeekNews(actor);
  const counts: NavCounts = {
    unreadComments: weekNews.total,
    firstNewsWeek: weekNews.firstNewsWeek,
    pendingJustifications: useDecidableJustifications(actor),
    authorizationsToReview: useAuthorizationsToReview(actor),
    unreadPosts: useUnreadPosts(actor),
    lowStock: useLowStockCount(actor),
  };
  // The foundation's name under the brand; only management and admin can read the settings.
  const foundation = useQuery({
    ...getApiSettingsFoundationOptions(),
    enabled: actor !== null && can(actor, 'settings.readFoundation'),
    retry: false,
    staleTime: 5 * 60_000,
  });
  const foundationName = foundation.data?.name?.trim() || null;
  const navigate = useNavigate();
  const userId = user?.id ?? null;
  // Only a session the API confirmed sends roll call marks, never the user cached offline.
  useAttendanceSync(offline ? null : userId);
  const unsent = useQueuedMarks(userId)?.length ?? 0;
  const [confirmSignOut, setConfirmSignOut] = useState(false);
  const logout = useMutation({
    ...postApiAuthLogoutMutation(),
    onSuccess: leave,
    // A 401 means the session is already gone, which is what logging out wanted.
    onError: (error) => {
      if (readApiError(error)?.code === 'unauthorized') void leave();
      else toast.error('Não foi possível sair agora. Tente novamente.');
    },
  });

  // The public layout drops the cached data once the protected screens are gone. On a shared
  // phone, the user cached for the offline roll call goes too; unsent marks stay (M6-D6).
  async function leave() {
    if (userId !== null) await forgetSignedOutUser(userId).catch(() => undefined);
    return navigate('/entrar', { replace: true });
  }

  function signOut() {
    if (unsent > 0) setConfirmSignOut(true);
    else logout.mutate({});
  }

  return (
    <div className="flex min-h-dvh flex-col">
      {/* Interactive elements placed on the indigo header use `focus-visible:outline-accent`. */}
      <header className="flex h-17 items-center justify-between gap-2 bg-primary px-2 text-primary-foreground md:h-15 md:px-4">
        {/* The shield fills the header minus an 8 px margin: 52 px in 68, 44 px in 60. */}
        <div className="flex min-w-0 items-center gap-2">
          <img
            src="/brand/shield.svg"
            alt=""
            width={52}
            height={52}
            className="size-13 shrink-0 md:size-11"
          />
          <span className="flex min-w-0 flex-col">
            <span className="truncate font-display text-xl leading-none font-bold">
              Escolinha JP
            </span>
            {foundationName && (
              <span
                data-slot="foundation-name"
                className="mt-1 hidden truncate text-xs leading-none md:block"
              >
                {foundationName}
              </span>
            )}
          </span>
        </div>
        <div className="ml-auto flex shrink-0 items-center gap-1">
          <Button
            asChild
            variant="ghost"
            className={cn(headerActionClass, 'min-w-11 px-2 sm:px-4')}
          >
            <Link to="/minha-conta" aria-label="Minha conta">
              <UserRound aria-hidden />
              <span className="hidden sm:inline">Minha conta</span>
            </Link>
          </Button>
          <Button
            type="button"
            variant="ghost"
            aria-label="Sair"
            onClick={signOut}
            disabled={logout.isPending}
            className={cn(headerActionClass, 'min-w-11 px-2 sm:px-4')}
          >
            <LogOut aria-hidden />
            <span className="hidden sm:inline">Sair</span>
          </Button>
        </div>
      </header>
      <ContextSwitcher />
      <PendingMarksBanner userId={userId} />
      {confirmSignOut && (
        <Dialog
          title="Sair com marcações pendentes?"
          role="alertdialog"
          onClose={() => setConfirmSignOut(false)}
        >
          <p className="mb-4">{signOutWarning(unsent)}</p>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button type="button" variant="secondary" onClick={() => setConfirmSignOut(false)}>
              Cancelar
            </Button>
            <Button
              type="button"
              onClick={() => {
                setConfirmSignOut(false);
                logout.mutate({});
              }}
            >
              Sair mesmo assim
            </Button>
          </div>
        </Dialog>
      )}
      <div className="flex flex-1">
        <Navigation orientation="side" items={items} counts={counts} />
        <main className="min-w-0 flex-1 p-4 pb-24 md:pb-4">{children}</main>
      </div>
      <Navigation orientation="bottom" items={items} counts={counts} />
    </div>
  );
}
