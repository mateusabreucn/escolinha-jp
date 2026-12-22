import { SearchX, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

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
  description?: string;
  /** Usually a `Button`; leave it out when the user cannot act. */
  action?: ReactNode;
  className?: string;
}

/** Centred in the space of a list: a muted 48 px circle with the icon, a title and a hint. */
export function EmptyState({ icon: Icon, title, description, action, className }: EmptyStateProps) {
  return (
    <div
      className={cn('flex flex-col items-center gap-3 px-4 py-12 text-center md:py-16', className)}
    >
      <div className="flex size-12 items-center justify-center rounded-full bg-muted text-muted-foreground">
        <Icon aria-hidden="true" className="size-6" />
      </div>
      <p className="text-base font-medium text-foreground">{title}</p>
      {description && (
        <p className="max-w-[40ch] text-base text-muted-foreground md:text-sm">{description}</p>
      )}
      {action && <div className="mt-1">{action}</div>}
    </div>
  );
}

interface ListEmptyStateProps extends Omit<EmptyStateProps, 'className'> {
  hasActiveFilters: boolean;
  /** Resets every active filter and search of the screen. */
  onClearFilters: () => void;
}

/**
 * The empty branch of a list. Without filters it shows `icon`, `title`, `description` and
 * `action`; with an active filter it says nothing matches and offers "Limpar filtros" instead.
 */
export function ListEmptyState({
  hasActiveFilters,
  onClearFilters,
  icon,
  title,
  description,
  action,
}: ListEmptyStateProps) {
  if (emptyVariant(0, hasActiveFilters) === 'no-results') {
    return (
      <EmptyState
        icon={SearchX}
        title={NO_RESULTS_TITLE}
        action={
          <Button variant="secondary" onClick={onClearFilters}>
            Limpar filtros
          </Button>
        }
      />
    );
  }
  return <EmptyState icon={icon} title={title} description={description} action={action} />;
}
