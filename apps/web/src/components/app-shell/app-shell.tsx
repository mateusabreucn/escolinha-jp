import { Ellipsis } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { Link, NavLink, useLocation } from 'react-router';
import { Dialog } from '@/components/ui/dialog';
import { PendingMarksBanner } from '@/features/attendance/pending-banner';
import { useDecidableJustifications } from '@/features/attendance/use-pending-justifications';
import { useWeekNews } from './use-week-news';
import { useAttendanceSync } from '@/features/attendance/use-attendance-sync';
import { PasswordExpiryBanner } from '@/features/auth/password-expiry-banner';
import { useCurrentActor } from '@/features/auth/use-current-actor';
import { ChatDock } from '@/features/chat/chat-dock';
import { useAuthorizationsToReview } from '@/features/events/use-authorizations-to-review';
import { useUnreadPosts } from '@/features/feed/use-unread-posts';
import { useLowStockCount } from '@/features/inventory/use-low-stock-count';
import { ContextSwitcher } from '@/features/my-area/context-switcher';
import { AccessibilityMenu } from '@/features/preferences/accessibility-menu';
import { isLargeText, usePreferences } from '@/features/preferences/preferences';
import { recordArea } from '@/features/preferences/recent-areas';
import { ThemeToggle } from '@/features/preferences/theme-toggle';
import { cn } from '@/lib/utils';
import { AccountMenu } from './account-menu';
import { CountBadge, NavCountsContext, hrefOf, type NavCounts } from './nav-badges';
import { visibleNavItems, type NavItem } from './nav-items';
import { useScrollAreas } from './use-scroll-areas';
import { useSignOut } from './use-sign-out';

// A `ghost` button on the indigo header: white text, the deep blue on hover, a yellow focus ring.
// 44 px on every width: the header has the room. In px: a small text keeps the touch area, and a
// large one leaves the room to the name of the panel.
const headerActionClass = cn(
  'min-h-[44px] min-w-[44px] px-0 md:min-h-[44px] md:min-w-[44px]',
  'text-primary-foreground hover:bg-header-hover focus-visible:outline-accent',
  'active:bg-header-hover data-[state=open]:bg-header-hover',
);

// The active entry: full-strength indigo on yellow, semibold, and a slightly larger icon.
const activeLinkClass = 'bg-accent font-semibold text-accent-foreground';

const navIconClass = (active: boolean) => (active ? 'size-5.5' : 'size-5');

const linkClass = cn(
  'flex min-h-11 items-center gap-2 rounded-md px-3 text-base font-medium text-muted-foreground md:min-h-control md:text-sm',
  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
);

// Icon above the label so four or five items fit in 360 px; a two-word label wraps, centred. The
// label stops growing where the longest one ("Documentos") would no longer fit its entry.
const bottomItemClass = cn(
  linkClass,
  'relative min-w-0 flex-1 flex-col justify-center gap-0.5 rounded-none px-1 text-center text-[length:min(var(--panel-text-xs),4.2vw)] md:text-xs',
);

// On the bottom bar the count sits over the icon; in a list it goes to the end of the line.
const bottomBadgeClass = 'absolute left-1/2 top-1 ml-1';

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
                  'font-semibold text-link before:absolute before:inset-x-4 before:top-0 before:h-[3px] before:rounded-b-full before:bg-accent',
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
  // The bottom bar holds at most five entries, four with a large text; past that, the last place is
  // "Mais", which opens the rest.
  const limit = isLargeText(usePreferences().textSize) ? 4 : 5;
  const overflow = orientation === 'bottom' && items.length > limit;
  return (
    <nav
      aria-label="Navegação principal"
      className={cn(
        orientation === 'bottom'
          ? 'fixed inset-x-0 bottom-0 z-10 flex justify-around border-t border-border bg-background pb-[env(safe-area-inset-bottom)] md:hidden'
          : 'hidden w-56 relative shrink-0 flex-col gap-1 overflow-y-auto overscroll-contain border-r border-border p-3 md:flex',
      )}
    >
      <NavigationLinks
        items={overflow ? items.slice(0, limit - 1) : items}
        orientation={orientation}
        counts={counts}
      />
      {overflow && <MoreMenu items={items.slice(limit - 1)} counts={counts} />}
    </nav>
  );
}

/**
 * The shield and the name of the panel, one link to the home. 8 px (10 px from md) above and below
 * the shield, and it starts where the menu does. On a phone the name keeps to one line while it
 * fits beside the three buttons; in less room, or with a large text, it goes on two, and on the
 * narrowest phones with a large text the shield stands for it. It is never cut.
 */
function BrandLink() {
  return (
    <Link
      to="/"
      className="flex min-h-11 items-center gap-2 rounded-md px-2 focus-visible:outline-2 focus-visible:outline-accent md:gap-3 md:px-3"
    >
      <img
        src="/brand/shield.svg"
        alt=""
        width={52}
        height={52}
        className="size-10 shrink-0 large-text:max-md:size-[48px] md:size-13"
      />
      <span className="text-[length:min(1rem,4.2vw)] leading-tight font-semibold whitespace-nowrap max-[360px]:flex max-[360px]:flex-col large-text:max-md:flex large-text:max-md:flex-col large-text:max-[360px]:sr-only md:text-xl">
        <span>Hub</span> <span>Escolinha JP</span>
      </span>
    </Link>
  );
}

/**
 * The frame of every signed-in screen. From `md` it is exactly the window: the header, the notices
 * and the side menu stay, and the space left (`main`) belongs to the `Page` on screen, which
 * scrolls its own content (or, in a short window, `main` scrolls; see `shell-fixed` in index.css).
 * Below `md` the document scrolls between the sticky header and the fixed bottom bar.
 */
export function AppShell({ children }: { children: ReactNode }) {
  // The toasts sit above the tab bar only while it is on screen (see `--toast-bottom` in index.css).
  useEffect(() => {
    document.documentElement.dataset.tabBar = '';
    return () => {
      delete document.documentElement.dataset.tabBar;
    };
  }, []);
  useScrollAreas();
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
  const userId = user?.id ?? null;
  // Only a session the API confirmed sends roll call marks, never the user cached offline.
  useAttendanceSync(offline ? null : userId);
  // What "Recentes" on the home lists.
  const { pathname } = useLocation();
  useEffect(() => {
    if (userId !== null) recordArea(userId, pathname, visibleNavItems(actor));
  }, [userId, pathname, actor]);
  const { signOut, signingOut, confirmation } = useSignOut(userId);

  return (
    <div className="flex min-h-dvh flex-col md:h-dvh md:overflow-hidden">
      {/* Interactive elements placed on the indigo header use `focus-visible:outline-accent`. */}
      <header className="sticky top-0 z-20 flex min-h-14 shrink-0 items-center justify-between gap-2 bg-header pt-[env(safe-area-inset-top)] pr-[max(0.5rem,env(safe-area-inset-right))] pl-[max(0.5rem,env(safe-area-inset-left))] text-primary-foreground md:min-h-18 md:pr-4 md:pl-3">
        <BrandLink />
        <div className="ml-auto flex shrink-0 items-center gap-1">
          <ThemeToggle className={headerActionClass} />
          <AccessibilityMenu className={headerActionClass} />
          <AccountMenu
            user={user}
            signOut={signOut}
            signingOut={signingOut}
            className={cn(headerActionClass, 'md:px-2')}
          />
        </div>
      </header>
      <PasswordExpiryBanner />
      <ContextSwitcher />
      <PendingMarksBanner userId={userId} />
      {confirmation}
      <div className="flex min-h-0 flex-1">
        <Navigation orientation="side" items={items} counts={counts} />
        <main className="relative flex min-w-0 flex-1 flex-col pb-(--tab-bar-space) md:@container-size/main md:overflow-y-auto md:pb-0">
          <NavCountsContext.Provider value={counts}>{children}</NavCountsContext.Provider>
        </main>
      </div>
      <Navigation orientation="bottom" items={items} counts={counts} />
      <ChatDock />
    </div>
  );
}
