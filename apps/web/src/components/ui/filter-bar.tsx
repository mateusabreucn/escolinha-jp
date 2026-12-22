import { ChevronDown } from 'lucide-react';
import { useId, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { cn } from '@/lib/utils';

/** A label above a control, the way every filter field is laid out. Sizing is the bar's job. */
export function FilterField({
  label,
  id,
  children,
  className,
}: {
  label: string;
  id: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('flex min-w-0 flex-col gap-1 md:min-w-32 md:flex-1', className)}>
      <Label htmlFor={id}>{label}</Label>
      {children}
    </div>
  );
}

interface FilterBarProps {
  /** The search `FilterField`. It stays visible on every width and is the widest field. */
  search?: ReactNode;
  /** The other filters, as `FilterField`s (or a checkbox label). They fold into "Filtros" below `md`. */
  children?: ReactNode;
  /** How many of the `children` filters are set; shown on the "Filtros" disclosure. */
  activeCount: number;
  /** True while the search has text, so "Limpar filtros" shows for a search alone. */
  searchActive?: boolean;
  /** Resets every filter and the search of the page: the same function the empty state calls. */
  onClear: () => void;
  /** Hide "Limpar filtros" while the list shows the empty state, which offers its own. */
  hideClear?: boolean;
  /** The form's accessible name. Default "Filtros". */
  label?: string;
}

/**
 * The quiet band between the page header and the list. From `md` it is one row in a `muted` band
 * (8 px radius, 12 px padding, 12 px gaps): the search first and widest, then the other filters,
 * then a ghost "Limpar filtros" that shows only while something is set. Below `md` the bar stacks:
 * the search on top, the other filters inside a "Filtros" disclosure that shows the active count
 * (a keyboard-operable button with `aria-expanded`), and the clear button last. The filters stay
 * mounted while the disclosure is closed, so their state is never lost.
 *
 * Use it on every list page that has a search or filters, with the page's own state: the bar holds
 * none. Put it 24 px under a `PageHeader` and 16 px over the list (the page stack's gap).
 */
export function FilterBar({
  search,
  children,
  activeCount,
  searchActive = false,
  onClear,
  hideClear = false,
  label = 'Filtros',
}: FilterBarProps) {
  const regionId = useId();
  const [open, setOpen] = useState(false);
  const hasFilters = children !== undefined && children !== null && children !== false;
  const showClear = !hideClear && (activeCount > 0 || searchActive);

  return (
    <form
      aria-label={label}
      className="flex flex-col gap-3 rounded-md bg-muted p-3 md:flex-row md:flex-wrap md:items-end"
      onSubmit={(event) => event.preventDefault()}
    >
      {search && <div className="min-w-0 md:flex-[2_1_10rem]">{search}</div>}
      {hasFilters && (
        <>
          <Button
            type="button"
            variant="secondary"
            className="w-full justify-between md:hidden"
            aria-expanded={open}
            aria-controls={regionId}
            onClick={() => setOpen(!open)}
          >
            <span className="flex items-center gap-2">
              Filtros
              {activeCount > 0 && (
                <span className="inline-flex min-w-6 items-center justify-center rounded-full bg-primary px-1.5 text-sm text-primary-foreground">
                  {activeCount}
                </span>
              )}
            </span>
            <ChevronDown
              aria-hidden="true"
              className={cn('size-4 transition-transform', open && 'rotate-180')}
            />
          </Button>
          <div id={regionId} className={cn('flex-col gap-3 md:contents', open ? 'flex' : 'hidden')}>
            {children}
          </div>
        </>
      )}
      {showClear && (
        <Button
          type="button"
          variant="ghost"
          className="w-full hover:bg-background md:w-auto"
          onClick={onClear}
        >
          Limpar filtros
        </Button>
      )}
    </form>
  );
}
