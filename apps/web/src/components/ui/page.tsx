import {
  createContext,
  useContext,
  useId,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { cn } from '@/lib/utils';
import { PageHeader, actionsOutletClass, type PageHeaderProps } from './page-header';

/** The outlets of the page around; `null` until they are on screen. */
interface Outlets {
  actions: HTMLElement | null;
  toolbar: HTMLElement | null;
}

/** `undefined` means there is no page around: a tab rendered on its own, in a test. */
const OutletsContext = createContext<Outlets | undefined>(undefined);

function Outlet({ name, children }: { name: keyof Outlets; children: ReactNode }) {
  const outlets = useContext(OutletsContext);
  if (outlets === undefined) return <>{children}</>;
  const outlet = outlets[name];
  return outlet === null ? null : createPortal(children, outlet);
}

/**
 * The create button of a tab ("Novo item"), in the title row of the page around it. The page keeps
 * one create button for whatever is on screen, always in the same place.
 */
export function PageActions({ children }: { children: ReactNode }) {
  return <Outlet name="actions">{children}</Outlet>;
}

/** The filters of a tab, in the page's fixed row, after the tabs of the page itself. */
export function PageToolbar({ children }: { children: ReactNode }) {
  return <Outlet name="toolbar">{children}</Outlet>;
}

/**
 * A readable line for fields and long text: one column, or the two of a `PageColumns` inside. For
 * the form of a tab; a page that is one form takes `width="form"`.
 */
export const formWidth = 'w-full max-w-3xl xl:has-data-[slot=page-columns]:max-w-[100rem]';

interface PageProps extends Omit<PageHeaderProps, 'titleId'> {
  /** The tabs and filters: a row that stays in place under the title while the content scrolls. */
  toolbar?: ReactNode;
  /**
   * `full` (the default) for lists, tables and dashboards. `form` keeps a form or a long text at a
   * readable line length, from the left edge; with a `PageColumns` inside, at the width of two.
   */
  width?: 'full' | 'form';
  children?: ReactNode;
}

/**
 * Every screen of the panel, inside the `AppShell`: it owns the padding, the width and the three
 * areas (title row, tabs and filters, content). A screen never centres or caps itself, and
 * never writes its own `h1`.
 *
 * From `md` the title and the toolbar stay and only the content scrolls; in a window too short for
 * that (`shell-fixed` in index.css) the whole page does. Below `md` the document scrolls. The
 * content is a flex column as tall as the space left, so an `EmptyState` in it can sit in the
 * middle: a wrapper between the two needs `flex-1`.
 *
 * ```tsx
 * <Page title="Usuários" actions={<Button>Novo usuário</Button>} toolbar={<FilterBar … />}>
 *   <DataList … />
 * </Page>
 * ```
 */
export function Page({
  title,
  description,
  actions,
  toolbar,
  back,
  media,
  width = 'full',
  children,
}: PageProps) {
  const titleId = useId();
  const page = useRef<HTMLDivElement>(null);
  const [actionsOutlet, setActionsOutlet] = useState<HTMLElement | null>(null);
  const [toolbarOutlet, setToolbarOutlet] = useState<HTMLElement | null>(null);

  return (
    <OutletsContext value={{ actions: actionsOutlet, toolbar: toolbarOutlet }}>
      <div
        ref={page}
        data-slot="page"
        className="group/page flex w-full flex-1 flex-col shell-fixed:h-full shell-fixed:flex-none"
      >
        <div
          data-slot="page-top"
          className={cn(
            'flex shrink-0 flex-col gap-4 border-b border-transparent px-4 pt-4 pb-3 md:px-8 md:pt-6 lg:px-10',
            // The same gutter as the content, so both end at the same right edge.
            'shell-fixed:overflow-hidden shell-fixed:[scrollbar-gutter:stable]',
            'shell-fixed:group-data-scrolled/page:border-border',
          )}
        >
          <PageHeader
            title={title}
            titleId={titleId}
            description={description}
            back={back}
            media={media}
            actions={
              <>
                {actions}
                <div
                  ref={setActionsOutlet}
                  data-slot="page-actions-outlet"
                  className={actionsOutletClass}
                />
              </>
            }
          />
          <div
            data-slot="page-toolbar"
            className={cn(
              'flex min-w-0 flex-col gap-3 md:flex-row md:flex-wrap md:items-end md:gap-x-6',
              // As tall as a label over its field, with or without one: going from a tab with
              // filters to one without them moves nothing.
              'md:min-h-15',
              'has-[>[data-slot=page-toolbar-outlet]:only-child:empty]:hidden',
            )}
          >
            {toolbar}
            <div ref={setToolbarOutlet} data-slot="page-toolbar-outlet" className="contents" />
          </div>
        </div>
        <div
          data-slot="page-content"
          role="region"
          aria-labelledby={titleId}
          onScroll={(event) => {
            if (event.target !== event.currentTarget) return;
            page.current?.toggleAttribute('data-scrolled', event.currentTarget.scrollTop > 0);
          }}
          className={cn(
            // `relative`: a visually hidden input inside scrolls with it, instead of making the
            // document taller.
            'relative flex flex-1 flex-col',
            'shell-fixed:min-h-48 shell-fixed:overflow-y-auto shell-fixed:overscroll-contain shell-fixed:[scrollbar-gutter:stable]',
            // The column names of a list stay at the top: the focus never lands under them.
            'shell-fixed:scroll-pt-12 shell-fixed:scroll-pb-4',
          )}
        >
          <div
            data-slot="page-body"
            className={cn(
              'flex w-full min-w-0 shrink-0 grow flex-col gap-4 px-4 pt-1 pb-4 md:px-8 md:pb-8 lg:px-10',
              width === 'form' && formWidth,
            )}
          >
            {children}
          </div>
        </div>
      </div>
    </OutletsContext>
  );
}

/**
 * Two columns from `xl`, one under the other before that: the sections of a long form side by side
 * (`equal`), or a text with what goes with it at the right (`aside`).
 */
export function PageColumns({
  variant = 'equal',
  className,
  ...props
}: ComponentProps<'div'> & { variant?: 'equal' | 'aside' }) {
  return (
    <div
      data-slot="page-columns"
      className={cn(
        'grid items-start gap-6 xl:gap-x-12',
        variant === 'equal'
          ? 'xl:grid-cols-2'
          : 'xl:grid-cols-[minmax(0,48rem)_minmax(20rem,1fr)] xl:max-w-[84rem]',
        className,
      )}
      {...props}
    />
  );
}
