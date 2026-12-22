import { useId, type ReactNode } from 'react';
import { cn } from '@/lib/utils';

interface PageHeaderProps {
  /** The page's one `h1`. */
  title: string;
  /** An optional line under the title, in the muted colour. */
  description?: string;
  /** The primary action(s), usually one `Button` ("Novo usuário"). Right of the title from `md`. */
  actions?: ReactNode;
  className?: string;
}

/**
 * The top of a panel page: the `h1` on the left, an optional one-line description under it and the
 * `actions` slot on the right. Below `md` the actions drop under the title and fill the width.
 *
 * Use it once per page, as the first block of the page stack (`flex flex-col gap-4`). It adds 8 px
 * of bottom margin to that 16 px gap, so the next block (the `FilterBar`, or the list when the
 * page has no filters) sits 24 px below. The block is a group named by the title, so a test or a
 * screen reader can scope to it ("the actions of Eventos").
 */
export function PageHeader({ title, description, actions, className }: PageHeaderProps) {
  const titleId = useId();
  return (
    <div
      role="group"
      aria-labelledby={titleId}
      className={cn(
        'mb-2 flex flex-col gap-3 md:flex-row md:items-start md:justify-between md:gap-4',
        className,
      )}
    >
      <div className="min-w-0">
        <h1 id={titleId} className="text-2xl leading-tight font-bold">
          {title}
        </h1>
        {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
      </div>
      {actions && (
        <div
          data-testid="page-header-actions"
          className="flex w-full flex-col gap-2 md:w-auto md:shrink-0 md:flex-row [&>*]:w-full md:[&>*]:w-auto"
        >
          {actions}
        </div>
      )}
    </div>
  );
}
