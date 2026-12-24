import { ArrowLeft } from 'lucide-react';
import { useId, type ReactNode } from 'react';
import { Link, type LinkProps } from 'react-router';
import { cn } from '@/lib/utils';
import { Button } from './button';

/** The way back to the page above this one, said as an action ("Voltar aos atletas"). */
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
 * The way back has a row of its own above the title, at the left edge of the content: every page
 * with one has it in the same place and the title starts where it does, whatever the label.
 *
 * `Page` renders it; a page never does. The block is a group named by the title, so a test or a
 * screen reader can scope to it ("the actions of Eventos").
 */
export function PageHeader({ title, titleId, description, actions, back, media }: PageHeaderProps) {
  const ownId = useId();
  const id = titleId ?? ownId;
  return (
    <div role="group" aria-labelledby={id} className="flex flex-col gap-3">
      {back && (
        <Button asChild variant="secondary" size="sm" className={backClass}>
          <Link to={back.to} state={back.state as unknown}>
            <ArrowLeft aria-hidden="true" />
            <span className="min-w-0 [overflow-wrap:anywhere]">{back.label}</span>
          </Link>
        </Button>
      )}
      <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between md:gap-4">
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
        {actions && (
          <div data-testid="page-header-actions" className={actionsClass}>
            {actions}
          </div>
        )}
      </div>
    </div>
  );
}

// Drawn 32 px tall from md, with a touch area of 44 px. Not wider than the page: a long label wraps.
const backClass = cn(
  'max-w-full shrink self-start text-sm',
  'md:after:absolute md:after:inset-x-0 md:after:top-1/2 md:after:h-11 md:after:-translate-y-1/2',
);

const stretch = '[&>*]:w-full md:[&>*]:w-auto';
const actionsClass = cn(
  'flex w-full flex-col gap-2 md:w-auto md:shrink-0 md:flex-row md:flex-wrap md:items-start md:justify-end',
  // Nothing in it (a tab that has no action): no gap either.
  'has-[>[data-slot=page-actions-outlet]:only-child:empty]:hidden',
  stretch,
);

/** Where `PageActions` lands: laid out as if its content were written in the actions. */
export const actionsOutletClass = cn('contents', stretch);
