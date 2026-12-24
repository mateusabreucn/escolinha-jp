import { ArrowLeft } from 'lucide-react';
import { useId, type ReactNode } from 'react';
import { Link, type LinkProps } from 'react-router';
import { cn } from '@/lib/utils';
import { Tooltip } from './tooltip';

/** The way back to the page above this one, named by where it leads ("Atletas"). */
export interface BackLink extends Pick<LinkProps, 'to' | 'state'> {
  label: string;
}

export interface PageHeaderProps {
  /** The page's one `h1`. */
  title: string;
  /** Its id, when something else is named by it. */
  titleId?: string;
  /** An optional line under the title, in the muted colour: a sentence, or a status and a date. */
  description?: ReactNode;
  /** The primary action(s), usually one `Button` ("Novo usuário"). Right of the title from `md`. */
  actions?: ReactNode;
  back?: BackLink;
  /** A photo or an avatar at the left of the title. */
  media?: ReactNode;
}

/**
 * The title row of a panel page: the `h1` on the left, an optional line under it and the `actions`
 * on the right. Below `md` the actions drop under the title and fill the width. The first line is
 * as tall as a button from `md`, so the title sits at the same height with and without actions.
 *
 * `Page` renders it; a page never does. The block is a group named by the title, so a test or a
 * screen reader can scope to it ("the actions of Eventos").
 */
export function PageHeader({ title, titleId, description, actions, back, media }: PageHeaderProps) {
  const ownId = useId();
  const id = titleId ?? ownId;
  return (
    <div
      role="group"
      aria-labelledby={id}
      className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between md:gap-4"
    >
      <div className="relative flex min-w-0 flex-col items-start md:flex-row md:gap-3">
        {back && (
          <Tooltip label={back.label} align="start">
            {/* From md the arrow hangs in the page's left padding: the title keeps its place. */}
            <Link
              to={back.to}
              state={back.state as unknown}
              className="-mt-2 flex min-h-11 items-center gap-1 text-sm font-medium text-link md:absolute md:top-0.5 md:right-full md:mt-0 md:min-h-0 md:size-8 md:justify-center md:rounded-md md:text-muted-foreground md:hover:bg-muted md:hover:text-foreground"
            >
              <ArrowLeft aria-hidden="true" className="size-4 md:size-5" />
              <span className="md:sr-only">{back.label}</span>
            </Link>
          </Tooltip>
        )}
        <div className="flex min-w-0 items-start gap-3">
          {media}
          <div className="min-w-0">
            <h1
              id={id}
              className="text-2xl leading-tight font-bold [overflow-wrap:anywhere] md:leading-9"
            >
              {title}
            </h1>
            {description && <div className="text-sm text-muted-foreground">{description}</div>}
          </div>
        </div>
      </div>
      {actions && (
        <div data-testid="page-header-actions" className={actionsClass}>
          {actions}
        </div>
      )}
    </div>
  );
}

const stretch = '[&>*]:w-full md:[&>*]:w-auto';
const actionsClass = cn(
  'flex w-full flex-col gap-2 md:w-auto md:shrink-0 md:flex-row md:flex-wrap md:items-start md:justify-end',
  // Nothing in it (a tab that has no action): no gap either.
  'has-[>[data-slot=page-actions-outlet]:only-child:empty]:hidden',
  stretch,
);

/** Where `PageActions` lands: laid out as if its content were written in the actions. */
export const actionsOutletClass = cn('contents', stretch);
