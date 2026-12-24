import type { LucideIcon } from 'lucide-react';
import { useId, useState, type ComponentProps, type CSSProperties, type ReactNode } from 'react';
import { Link } from 'react-router';
import { Button, type ButtonProps } from '@/components/ui/button';
import { Tooltip } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';

/** Where a column's value goes on a phone card; from `md` every column is a table column. */
export type CardSlot = 'subtitle' | 'badge' | 'body';

export interface DataColumn<T> {
  /** Stable key of the column. */
  key: string;
  /** The header text, sentence case. Also the label on the card when `labelOnCard` is set. */
  label: string;
  render: (item: T) => ReactNode;
  /** The column's track from `md`: a CSS length or `fr` (default `1fr`). Never `auto`. */
  width?: string;
  align?: 'start' | 'end';
  /**
   * Phone card slot: `subtitle` is a muted line under the name, `badge` sits top right, `body`
   * (default) is a line of its own. The first column is always the name (the row header).
   */
  slot?: CardSlot;
  /** Show "Label:" before the value on the card (the header row is not there on phones). */
  labelOnCard?: boolean;
  /** Wrap long text onto more lines from `md` instead of truncating it (the row grows). */
  wrap?: boolean;
  /** Drop the column from the phone card (`md`), or also from the table below `lg`. */
  hideBelow?: 'md' | 'lg';
  /** The full text for the tooltip of a cut cell, when it is not the text that was cut. */
  title?: (item: T) => string | undefined;
}

/** The button stretched over a row: its accessible name and what it does. */
export interface RowButton<T> {
  label: (item: T) => string;
  /** The button holds the focus when this runs, so a dialog can give it back on close. */
  onClick: (item: T) => void;
}

/** One row of a section; `depth` indents a nested row (the modalities tree). */
export interface DataRow<T> {
  item: T;
  depth?: number;
}

/** A group of rows under a heading (disciplines by modality). Without a heading it is just rows. */
export interface DataSection<T> {
  id: string;
  heading?: string;
  rows: DataRow<T>[];
}

interface DataListProps<T> {
  /** Names the table for assistive technology ("Usuários"). */
  label: string;
  columns: DataColumn<T>[];
  /** A flat list. Use `sections` for headings or nesting. */
  items?: T[];
  sections?: DataSection<T>[];
  getKey: (item: T) => string;
  /** The name of a row and of its card: what a screen reader reads for the whole item. */
  getLabel: (item: T) => string;
  /** The last column ("Ações"): one `RowAction` per action the actor may take. */
  actions?: (item: T) => ReactNode;
  /** Width of the actions column from `md` (default fits four 32 px icon buttons). */
  actionsWidth?: string;
  /** When the item has a detail page, the whole row is a link to it. */
  rowHref?: (item: T) => string;
  /** When the item opens in place (a dialog), the whole row is a button. */
  rowButton?: RowButton<T>;
  /** Shown instead of the table when there are no rows: a `ListEmptyState`. */
  empty?: ReactNode;
  /** Skeleton rows with the same columns, while the first page loads. */
  loading?: boolean;
  skeletonRows?: number;
  /** Dim the rows while the next page loads (`isPlaceholderData`). */
  stale?: boolean;
  /** Extra classes for one row (a left edge on a row that needs attention). */
  rowClassName?: (item: T) => string | undefined;
  className?: string;
}

const DEFAULT_ACTIONS_WIDTH = '9.5rem';

const slotClass: Record<CardSlot | 'title' | 'actions', string> = {
  title: 'font-semibold as-table:font-medium',
  subtitle: 'col-span-2 text-muted-foreground as-table:col-span-1 as-table:text-foreground',
  badge:
    'col-start-2 row-start-1 justify-self-end as-table:col-start-auto as-table:row-start-auto as-table:justify-self-start',
  body: 'col-span-2 as-table:col-span-1',
  actions:
    'relative z-10 col-span-2 mt-1 flex flex-wrap gap-2 as-table:col-span-1 as-table:mt-0 as-table:flex-nowrap as-table:justify-end as-table:gap-1',
};

const hiddenClass = { md: 'hidden as-table:block', lg: 'hidden as-table:lg:block' };

function template<T>(columns: DataColumn<T>[], actionsWidth: string | null): string {
  const tracks = columns.map((column) => `minmax(0,${column.width ?? '1fr'})`);
  if (actionsWidth) tracks.push(`minmax(0,${actionsWidth})`);
  return tracks.join(' ');
}

/** The tracks from `md`, and from `lg` where the columns hidden until then come back. */
function templates<T>(columns: DataColumn<T>[], actionsWidth: string | null): CSSProperties {
  const md = columns.filter((column) => column.hideBelow !== 'lg');
  return {
    '--cols': template(md, actionsWidth),
    '--cols-lg': template(columns, actionsWidth),
  } as CSSProperties;
}

/** Phone card: two tracks (name and badge); from `md` the shared `--cols` template. */
const rowGrid =
  'grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-1 as-table:grid-cols-[var(--cols)] as-table:gap-x-4 as-table:lg:grid-cols-[var(--cols-lg)]';

function cellClass<T>(column: DataColumn<T>, content: ReactNode, first: boolean): string {
  const slot = first ? 'title' : (column.slot ?? 'body');
  const isText = typeof content === 'string' || typeof content === 'number';
  return cn(
    'min-w-0',
    slotClass[slot],
    isText && '[overflow-wrap:anywhere]',
    isText && !column.wrap && 'cut-cells:truncate cut-cells:[overflow-wrap:normal]',
    column.align === 'end' && 'as-table:text-right',
    column.hideBelow && hiddenClass[column.hideBelow],
  );
}

/** The text of a cell that did not fit, and how far from the row's left edge it starts. */
interface CutText {
  text: string;
  offset: number;
}

/** What `cell` had to cut with an ellipsis, itself or inside it; `null` when everything fits. */
function cutTextOf(cell: Element, row: Element): CutText | null {
  const cut = [cell, ...cell.querySelectorAll('[class*="truncate"]')].find(
    (element) =>
      element.matches('[class*="truncate"]') && element.scrollWidth > element.clientWidth,
  );
  if (!cut) return null;
  // The name of the field shows on the phone card only: from `md` it is not part of the text.
  const label = cut === cell ? (cell.querySelector('[data-card-label]')?.textContent ?? '') : '';
  const text = cell.getAttribute('data-text') ?? cut.textContent.slice(label.length);
  if (!text) return null;
  return { text, offset: cut.getBoundingClientRect().x - row.getBoundingClientRect().x };
}

/**
 * The tooltip of a row's cut texts. It hangs on the row and not on each cell because the link of a
 * row lies over all of its cells: the cell is the one under the pointer, or the one with the focus.
 */
function CutTextTooltip({ children, ...props }: ComponentProps<'div'>) {
  const [cut, setCut] = useState<CutText | null>(null);
  const show = (next: CutText | null) =>
    setCut((shown) =>
      shown?.text === next?.text && shown?.offset === next?.offset ? shown : next,
    );
  return (
    <Tooltip label={cut?.text ?? null} align="start" alignOffset={cut?.offset}>
      <div
        {...props}
        onPointerMove={(event) => {
          const row = event.currentTarget;
          const cell = [...row.children].find((child) => {
            const { left, right } = child.getBoundingClientRect();
            return event.clientX >= left && event.clientX <= right;
          });
          const next = cell ? cutTextOf(cell, row) : null;
          show(next);
          // Handled: the wait for the tooltip only starts over a cut text.
          if (!next) event.preventDefault();
        }}
        onFocus={(event) => {
          const row = event.currentTarget;
          const cell = event.target.closest('[role="rowheader"], [role="cell"]');
          const next = cell ? cutTextOf(cell, row) : null;
          show(next);
          if (!next) event.preventDefault();
        }}
      >
        {children}
      </div>
    </Tooltip>
  );
}

function DataRowView<T>({
  row,
  columns,
  cols,
  getLabel,
  actions,
  rowHref,
  rowButton,
  rowClassName,
  leveled,
}: {
  row: DataRow<T>;
  columns: DataColumn<T>[];
  cols: CSSProperties;
  getLabel: (item: T) => string;
  actions?: (item: T) => ReactNode;
  rowHref?: (item: T) => string;
  rowButton?: RowButton<T>;
  rowClassName?: (item: T) => string | undefined;
  leveled: boolean;
}) {
  const { item, depth = 0 } = row;
  const name = getLabel(item);
  return (
    <CutTextTooltip
      role="row"
      aria-label={name}
      aria-level={leveled ? depth + 1 : undefined}
      style={cols}
      className={cn(
        rowGrid,
        'relative items-center rounded-md border border-border bg-background p-3 text-base',
        'as-table:min-h-12 as-table:rounded-none as-table:border-0 as-table:border-b as-table:bg-transparent as-table:px-3 as-table:py-2 as-table:text-sm',
        'as-table:hover:bg-muted',
        rowClassName?.(item),
      )}
    >
      {columns.map((column, index) => {
        const content = column.render(item);
        const first = index === 0;
        const href = first ? rowHref?.(item) : undefined;
        return (
          <div
            key={column.key}
            role={first ? 'rowheader' : 'cell'}
            data-text={column.title?.(item)}
            style={first && depth > 0 ? { paddingInlineStart: `${depth * 1.25}rem` } : undefined}
            className={cellClass(column, content, first)}
          >
            {column.labelOnCard && !first && (
              <span data-card-label className="mr-1 text-muted-foreground as-table:hidden">
                {column.label}:
              </span>
            )}
            {href ? (
              <RowLink to={href}>{content}</RowLink>
            ) : first && rowButton ? (
              <button
                type="button"
                aria-label={rowButton.label(item)}
                className={cn('cursor-pointer text-left after:absolute after:inset-0', linkFocus)}
                onClick={(event) => {
                  // Safari does not focus a clicked button; a dialog returns focus to it.
                  event.currentTarget.focus();
                  rowButton.onClick(item);
                }}
              >
                {content}
              </button>
            ) : (
              content
            )}
          </div>
        );
      })}
      {actions && (
        <div role="cell" className={slotClass.actions}>
          {actions(item)}
        </div>
      )}
    </CutTextTooltip>
  );
}

function SkeletonRows<T>({
  columns,
  cols,
  withActions,
  count,
}: {
  columns: DataColumn<T>[];
  cols: CSSProperties;
  withActions: boolean;
  count: number;
}) {
  return (
    <div role="rowgroup" aria-hidden="true" className="flex flex-col gap-2 as-table:gap-0">
      {Array.from({ length: count }, (_, index) => (
        <div
          key={index}
          data-skeleton-row=""
          style={cols}
          className={cn(
            rowGrid,
            'items-center rounded-md border border-border p-3',
            'as-table:min-h-12 as-table:rounded-none as-table:border-0 as-table:border-b as-table:px-3 as-table:py-2',
          )}
        >
          {columns.map((column, position) => (
            <div
              key={column.key}
              className={cn(
                'h-4 rounded bg-muted motion-safe:animate-pulse',
                slotClass[position === 0 ? 'title' : (column.slot ?? 'body')],
                position === 0 ? 'w-3/4' : column.slot === 'badge' ? 'w-16' : 'w-2/3',
                column.hideBelow && hiddenClass[column.hideBelow],
              )}
            />
          ))}
          {withActions && (
            <div className="col-span-2 h-8 w-28 rounded bg-muted as-table:col-span-1 as-table:ml-auto motion-safe:animate-pulse" />
          )}
        </div>
      ))}
    </div>
  );
}

/**
 * The list of records of a panel screen: a real table on desktop (a header naming every column,
 * 48 px rows with a hairline divider, no outer card), compact cards on phones. One DOM tree: the
 * rows are `role="row"` grids, so a screen reader announces columns on desktop, and `as-table:` classes
 * turn each row into a card below `md` (8 px radius, 12 px padding, hairline border). Each card is
 * one row named by `getLabel`.
 *
 * - The first column is the name: the row header, semibold on the card, and the link target when
 *   `rowHref` is set (the link stretches over the whole row; the actions sit above it).
 * - Other columns pick their phone slot: `subtitle`, `badge` (top right) or `body`.
 * - `rowButton` makes the row a button for items that open in a dialog instead of a page.
 * - `actions` is the last column; build it from `RowAction`s.
 * - Pass `loading` for skeleton rows and `empty` (a `ListEmptyState`) for the empty branch. The
 *   screen keeps its own error state.
 *
 * ```tsx
 * <DataList label="Usuários" columns={columns} items={users} getKey={(u) => u.id}
 *   getLabel={(u) => u.fullName} actions={(u) => <RowAction label="Editar" icon={Pencil} />} />
 * ```
 */
export function DataList<T>({
  label,
  columns,
  items,
  sections,
  getKey,
  getLabel,
  actions,
  actionsWidth = DEFAULT_ACTIONS_WIDTH,
  rowHref,
  rowButton,
  empty,
  loading = false,
  skeletonRows = 5,
  stale = false,
  rowClassName,
  className,
}: DataListProps<T>) {
  const headingPrefix = useId();
  const groups: DataSection<T>[] = sections ?? [
    { id: 'all', rows: (items ?? []).map((item) => ({ item })) },
  ];
  const rowCount = groups.reduce((sum, group) => sum + group.rows.length, 0);
  const leveled = groups.some((group) => group.rows.some((row) => (row.depth ?? 0) > 0));
  const cols = templates(columns, actions ? actionsWidth : null);
  const span = columns.length + (actions ? 1 : 0);

  if (!loading && rowCount === 0 && empty) return <>{empty}</>;

  return (
    <>
      {loading && (
        <p role="status" className="sr-only">
          Carregando…
        </p>
      )}
      <div
        role="table"
        aria-label={label}
        aria-busy={loading || undefined}
        // The 12 px a row has at each side hang out from md, so its text lines up with the title.
        className={cn(
          'flex flex-col gap-6 as-table:-mx-3 as-table:gap-0',
          stale && 'opacity-60',
          className,
        )}
      >
        <div
          role="rowgroup"
          className="hidden bg-background as-table:sticky as-table:top-0 as-table:z-20 as-table:block"
        >
          <div
            role="row"
            style={cols}
            className={cn(
              'hidden items-end border-b border-border px-3 pt-1 pb-2 text-xs font-semibold text-muted-foreground',
              'as-table:grid as-table:grid-cols-[var(--cols)] as-table:gap-x-4 as-table:lg:grid-cols-[var(--cols-lg)]',
            )}
          >
            {columns.map((column) => (
              <div
                key={column.key}
                role="columnheader"
                className={cn(
                  'min-w-0',
                  column.align === 'end' && 'text-right',
                  column.hideBelow === 'lg' && hiddenClass.lg,
                )}
              >
                {column.label}
              </div>
            ))}
            {actions && (
              <div role="columnheader" className="min-w-0 text-right">
                Ações
              </div>
            )}
          </div>
        </div>
        {loading ? (
          <SkeletonRows
            columns={columns}
            cols={cols}
            withActions={actions !== undefined}
            count={skeletonRows}
          />
        ) : (
          groups.map((group) => {
            const headingId = `${headingPrefix}-${group.id}`;
            return (
              <div
                key={group.id}
                role="rowgroup"
                aria-labelledby={group.heading ? headingId : undefined}
                className="flex flex-col gap-2 as-table:gap-0"
              >
                {group.heading && (
                  <div role="row">
                    <div
                      role="cell"
                      aria-colspan={span}
                      className="as-table:rounded-md as-table:bg-muted as-table:px-3 as-table:py-2"
                    >
                      <h2 id={headingId} className="text-lg font-semibold as-table:text-sm">
                        {group.heading}
                      </h2>
                    </div>
                  </div>
                )}
                {group.rows.map((row) => (
                  <DataRowView
                    key={getKey(row.item)}
                    row={row}
                    columns={columns}
                    cols={cols}
                    getLabel={getLabel}
                    actions={actions}
                    rowHref={rowHref}
                    rowButton={rowButton}
                    rowClassName={rowClassName}
                    leveled={leveled}
                  />
                ))}
              </div>
            );
          })
        )}
      </div>
    </>
  );
}

const linkFocus = 'focus-visible:outline-2 focus-visible:outline-ring';
// A linked name: weight and colour at rest, the underline only under the pointer (on the row too).
const nameLink = cn('font-medium text-link hover:underline', linkFocus);

/**
 * A link for the name cell when it holds more than text (a photo, a badge): it stretches over the
 * whole row like `rowHref`. The actions and `CellLink`s sit above it.
 */
export function RowLink({ className, ...props }: ComponentProps<typeof Link>) {
  return <Link className={cn(nameLink, 'after:absolute after:inset-0', className)} {...props} />;
}

/** A link inside another cell (an athlete, an item): 44 px tall on phones, above the row link. */
export function CellLink({ className, ...props }: ComponentProps<typeof Link>) {
  return (
    <Link
      className={cn(
        nameLink,
        'relative z-10 inline-flex min-h-11 items-center as-table:min-h-0',
        className,
      )}
      {...props}
    />
  );
}

interface RowActionProps extends Pick<ButtonProps, 'onClick' | 'disabled' | 'variant'> {
  /** The visible text on phones and the tooltip on desktop. */
  label: string;
  /** The accessible name when it must name the item ("Editar Maria"). Defaults to `label`. */
  ariaLabel?: string;
  /** With an icon, desktop shows the icon alone (32 px square) and phones show icon and text. */
  icon?: LucideIcon;
}

/** A compact action of a row: 44 px touch target on phones, 32 px from `md`. */
export function RowAction({
  label,
  ariaLabel,
  icon: Icon,
  variant = 'secondary',
  ...props
}: RowActionProps) {
  const button = (
    <Button
      type="button"
      variant={variant}
      size="sm"
      aria-label={ariaLabel ?? label}
      className={cn('text-sm', Icon && 'as-table:w-control-sm as-table:px-0')}
      {...props}
    >
      {Icon && <Icon aria-hidden="true" />}
      <span className={cn(Icon && 'as-table:sr-only')}>{label}</span>
    </Button>
  );
  // A button that shows its text has nothing to add.
  return Icon ? <Tooltip label={label}>{button}</Tooltip> : button;
}
