import { Fragment, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { cn } from '@/lib/utils';
import { useIsWide } from '@/lib/use-is-wide';

export interface CatalogItem {
  id: string;
  name: string;
  active: boolean;
}

/** An extra column: a header and what each item shows under it. */
export interface Column<T> {
  header: string;
  cell: (item: T) => ReactNode;
}

/** One row; `children` are the rows nested one level below it (the modalities tree). */
export interface Row<T> {
  item: T;
  children?: Row<T>[];
}

/** A titled group of rows (disciplines by modality), or the whole list without a heading. */
export interface Section<T> {
  id: string;
  heading?: string;
  rows: Row<T>[];
}

export interface ListProps<T extends CatalogItem> {
  /** Names the list or table for assistive technology. */
  label: string;
  sections: Section<T>[];
  columns: Column<T>[];
  onEdit: (item: T) => void;
  onToggle: (item: T) => void;
}

function InactiveBadge() {
  return (
    <span className="shrink-0 rounded-full border border-border bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground">
      Inativo
    </span>
  );
}

function Actions<T extends CatalogItem>({
  item,
  onEdit,
  onToggle,
}: Pick<ListProps<T>, 'onEdit' | 'onToggle'> & { item: T }) {
  return (
    <div className="flex flex-wrap gap-2">
      <Button
        variant="secondary"
        size="sm"
        aria-label={`Editar ${item.name}`}
        onClick={() => onEdit(item)}
      >
        Editar
      </Button>
      <Button
        variant="secondary"
        size="sm"
        aria-label={`${item.active ? 'Desativar' : 'Reativar'} ${item.name}`}
        onClick={() => onToggle(item)}
      >
        {item.active ? 'Desativar' : 'Reativar'}
      </Button>
    </div>
  );
}

function CardRows<T extends CatalogItem>({
  rows,
  columns,
  onEdit,
  onToggle,
}: Omit<ListProps<T>, 'label' | 'sections'> & { rows: Row<T>[] }) {
  return rows.map(({ item, children }) => (
    <li key={item.id} aria-label={item.name} className="flex flex-col gap-2">
      <Card className="flex flex-col gap-3">
        <div className="flex items-start justify-between gap-3">
          <p className="min-w-0 break-words font-semibold">{item.name}</p>
          {!item.active && <InactiveBadge />}
        </div>
        {columns.length > 0 && (
          <dl className="flex flex-col gap-1 text-sm">
            {columns.map((column) => (
              <div key={column.header} className="flex flex-wrap gap-x-2">
                <dt className="text-muted-foreground">{column.header}:</dt>
                <dd className="min-w-0 break-words">{column.cell(item)}</dd>
              </div>
            ))}
          </dl>
        )}
        <Actions item={item} onEdit={onEdit} onToggle={onToggle} />
      </Card>
      {children && children.length > 0 && (
        <ul
          aria-label={`Dentro de ${item.name}`}
          className="ml-4 flex flex-col gap-2 border-l-2 border-border pl-3"
        >
          <CardRows rows={children} columns={columns} onEdit={onEdit} onToggle={onToggle} />
        </ul>
      )}
    </li>
  ));
}

function Cards<T extends CatalogItem>({ label, sections, ...rest }: ListProps<T>) {
  return (
    <div className="flex flex-col gap-6">
      {sections.map((section) => {
        const headingId = `section-${section.id}`;
        const list = (
          <ul aria-label={section.heading ?? label} className="flex flex-col gap-3">
            <CardRows rows={section.rows} {...rest} />
          </ul>
        );
        return section.heading ? (
          <div
            key={section.id}
            role="group"
            aria-labelledby={headingId}
            className="flex flex-col gap-3"
          >
            <h2 id={headingId} className="text-lg font-semibold">
              {section.heading}
            </h2>
            {list}
          </div>
        ) : (
          <div key={section.id}>{list}</div>
        );
      })}
    </div>
  );
}

function TableRows<T extends CatalogItem>({
  rows,
  depth,
  columns,
  onEdit,
  onToggle,
}: Omit<ListProps<T>, 'label' | 'sections'> & { rows: Row<T>[]; depth: number }) {
  return rows.map(({ item, children }) => (
    <Fragment key={item.id}>
      <tr className="border-t border-border align-top">
        <th scope="row" className={cn('px-3 py-2 text-left font-medium', depth > 0 && 'pl-8')}>
          <span className="flex flex-wrap items-center gap-2">
            {item.name}
            {!item.active && <InactiveBadge />}
          </span>
        </th>
        {columns.map((column) => (
          <td key={column.header} className="px-3 py-2">
            {column.cell(item)}
          </td>
        ))}
        <td className="px-3 py-2">
          <Actions item={item} onEdit={onEdit} onToggle={onToggle} />
        </td>
      </tr>
      {children && (
        <TableRows
          rows={children}
          depth={depth + 1}
          columns={columns}
          onEdit={onEdit}
          onToggle={onToggle}
        />
      )}
    </Fragment>
  ));
}

function Table<T extends CatalogItem>({ label, sections, columns, ...rest }: ListProps<T>) {
  const span = columns.length + 2;
  return (
    <table aria-label={label} className="w-full border-collapse text-sm">
      <thead>
        <tr className="text-left text-muted-foreground">
          <th scope="col" className="px-3 py-2 font-medium">
            Nome
          </th>
          {columns.map((column) => (
            <th key={column.header} scope="col" className="px-3 py-2 font-medium">
              {column.header}
            </th>
          ))}
          <th scope="col" className="px-3 py-2 font-medium">
            Ações
          </th>
        </tr>
      </thead>
      {sections.map((section) => (
        <tbody key={section.id}>
          {section.heading && (
            <tr className="bg-muted">
              <th scope="colgroup" colSpan={span} className="px-3 py-2 text-left font-semibold">
                {section.heading}
              </th>
            </tr>
          )}
          <TableRows rows={section.rows} depth={0} columns={columns} {...rest} />
        </tbody>
      ))}
    </table>
  );
}

/** Cards on a phone, a table from the `sm` breakpoint up. Only one of them is in the page. */
export function CatalogList<T extends CatalogItem>(props: ListProps<T>) {
  const wide = useIsWide();
  return wide ? <Table {...props} /> : <Cards {...props} />;
}
