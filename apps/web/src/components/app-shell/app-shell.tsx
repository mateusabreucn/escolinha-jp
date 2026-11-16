import type { ReactNode } from 'react';
import { NavLink } from 'react-router';
import { cn } from '@/lib/utils';
import { navItems } from './nav-items';

const linkClass = cn(
  'flex min-h-11 items-center gap-2 rounded-md px-3 text-sm font-medium text-muted-foreground',
  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
);

function Navigation({ orientation }: { orientation: 'bottom' | 'side' }) {
  return (
    <nav
      aria-label="Navegação principal"
      className={cn(
        orientation === 'bottom'
          ? 'fixed inset-x-0 bottom-0 z-10 flex justify-around border-t border-border bg-background pb-[env(safe-area-inset-bottom)] md:hidden'
          : 'hidden w-56 shrink-0 flex-col gap-1 border-r border-border p-3 md:flex',
      )}
    >
      {navItems.map(({ label, to, icon: Icon }) => (
        <NavLink
          key={to}
          to={to}
          className={({ isActive }) =>
            cn(
              linkClass,
              orientation === 'side' &&
                (isActive
                  ? 'bg-accent text-accent-foreground'
                  : 'hover:bg-muted hover:text-foreground'),
              orientation === 'bottom' && 'relative flex-1 justify-center rounded-none',
              // Active state on mobile: weight and a yellow bar, never colour alone.
              orientation === 'bottom' &&
                isActive &&
                'font-semibold text-primary before:absolute before:inset-x-4 before:top-0 before:h-[3px] before:rounded-b-full before:bg-accent',
            )
          }
        >
          <Icon aria-hidden className="size-5" />
          {label}
        </NavLink>
      ))}
    </nav>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col">
      {/* Interactive elements placed on the indigo header use `focus-visible:outline-accent`. */}
      <header className="flex items-center gap-2 bg-primary px-4 py-3 text-primary-foreground">
        <img src="/brand/shield-mark.png" alt="" width={23} height={28} className="h-7 w-auto" />
        <span className="text-lg font-semibold">Escolinha JP</span>
      </header>
      <div className="flex flex-1">
        <Navigation orientation="side" />
        <main className="min-w-0 flex-1 p-4 pb-24 md:pb-4">{children}</main>
      </div>
      <Navigation orientation="bottom" />
    </div>
  );
}
