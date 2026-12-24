import { LayoutGrid } from 'lucide-react';
import { useContext, useId } from 'react';
import { Link } from 'react-router';
import { EmptyState } from '@/components/ui/empty-state';
import { CountBadge, NavCountsContext, hrefOf, type NavCounts } from './nav-badges';
import type { NavItem } from './nav-items';

function Tile({ item, counts }: { item: NavItem; counts: NavCounts }) {
  const { label, icon: Icon, badge, description } = item;
  const nameId = useId();
  const descriptionId = useId();
  return (
    <Link
      to={hrefOf(item, counts)}
      aria-labelledby={nameId}
      aria-describedby={descriptionId}
      className="flex h-full min-h-16 cursor-pointer items-start gap-3 rounded-md border border-border bg-background p-4 hover:border-link hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
    >
      <Icon aria-hidden className="mt-0.5 size-5 shrink-0 text-link" />
      <span className="flex min-w-0 flex-col gap-1">
        <span id={nameId} className="text-base leading-6 font-semibold text-foreground">
          {label}
          {badge && <CountBadge kinds={[badge]} counts={counts} className="ml-2" />}
        </span>
        <span id={descriptionId} className="text-sm text-muted-foreground">
          {description}
        </span>
      </span>
    </Link>
  );
}

/** The last areas the person visited, as a quiet row above the tiles. Nothing when there is none. */
export function RecentShortcuts({ items }: { items: NavItem[] }) {
  const counts = useContext(NavCountsContext);
  const titleId = useId();
  if (items.length === 0) return null;
  return (
    <nav aria-labelledby={titleId} className="flex flex-col gap-2">
      <h2 id={titleId} className="text-sm font-semibold text-muted-foreground">
        Recentes
      </h2>
      <ul className="flex flex-wrap gap-2">
        {items.map((item) => (
          <li key={item.to} className="min-w-0">
            <Link
              to={hrefOf(item, counts)}
              className="flex min-h-11 items-center gap-2 rounded-md border border-transparent bg-muted px-3 text-base font-medium hover:border-link focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring md:min-h-control md:text-sm"
            >
              <item.icon aria-hidden className="size-4 shrink-0 text-link" />
              {item.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/** The menu areas in `items` as tiles, with the counts the menu shows. */
export function NavShortcuts({ items }: { items: NavItem[] }) {
  const counts = useContext(NavCountsContext);
  if (items.length === 0) {
    return (
      <EmptyState
        icon={LayoutGrid}
        title="Nenhuma área disponível"
        description="Fale com a administração para liberar o seu acesso."
      />
    );
  }
  return (
    <nav aria-label="Atalhos">
      <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
        {items.map((item) => (
          <li key={item.to}>
            <Tile item={item} counts={counts} />
          </li>
        ))}
      </ul>
    </nav>
  );
}
