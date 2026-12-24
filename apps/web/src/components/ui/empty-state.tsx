import { SearchX, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';

export type EmptyVariant = 'empty' | 'no-results';

/**
 * Which empty state a list shows: `null` while it has items, "no-results" when a filter or search
 * is active and nothing matches, "empty" when nothing exists yet.
 */
export function emptyVariant(itemCount: number, hasActiveFilters: boolean): EmptyVariant | null {
  if (itemCount > 0) return null;
  return hasActiveFilters ? 'no-results' : 'empty';
}

export const NO_RESULTS_TITLE = 'Nenhum resultado para os filtros aplicados.';

interface EmptyStateProps {
  icon: LucideIcon;
  title: string;
  /** What the person can do about it ("Use “Novo grupo” para criar o primeiro."). */
  description?: string;
}

/**
 * Nothing to show: a muted 48 px circle with the icon, a title and what to do next. It holds no
 * button, because the page's one create button is in the title row. From `md` it sits in the middle
 * of the content area, so every element between it and the `Page` must be a flex column that grows
 * (`flex flex-1 flex-col`).
 */
export function EmptyState(props: EmptyStateProps) {
  return <Centred {...props} />;
}

function Centred({
  icon: Icon,
  title,
  description,
  children,
}: EmptyStateProps & { children?: ReactNode }) {
  return (
    <div
      data-slot="empty-state"
      className="flex flex-col items-center justify-center px-4 py-12 text-center md:flex-1 md:py-6"
    >
      <div data-slot="empty-state-body" className="flex flex-col items-center gap-3">
        <div className="flex size-12 items-center justify-center rounded-full bg-muted text-muted-foreground">
          <Icon aria-hidden="true" className="size-6" />
        </div>
        <p className="text-base font-medium text-foreground">{title}</p>
        {description && (
          <p className="max-w-[40ch] text-base text-muted-foreground md:text-sm">{description}</p>
        )}
        {children && <div className="mt-1">{children}</div>}
      </div>
    </div>
  );
}

interface ListEmptyStateProps extends EmptyStateProps {
  hasActiveFilters: boolean;
  /** Resets every active filter and search of the screen. */
  onClearFilters: () => void;
}

/**
 * The empty branch of a list. Without filters it shows `icon`, `title` and
 * `description`; with an active filter it says nothing matches and offers "Limpar filtros", the
 * only action an empty state has.
 */
export function ListEmptyState({
  hasActiveFilters,
  onClearFilters,
  icon,
  title,
  description,
}: ListEmptyStateProps) {
  if (emptyVariant(0, hasActiveFilters) === 'no-results') {
    return (
      <Centred icon={SearchX} title={NO_RESULTS_TITLE}>
        <Button variant="secondary" onClick={onClearFilters}>
          Limpar filtros
        </Button>
      </Centred>
    );
  }
  return <EmptyState icon={icon} title={title} description={description} />;
}
