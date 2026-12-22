import { Pencil, Power, RotateCcw } from 'lucide-react';
import type { ReactNode } from 'react';
import {
  DataList,
  RowAction,
  type DataColumn,
  type DataRow,
  type DataSection,
} from '@/components/ui/data-list';
import { StatusBadge } from '@/components/ui/status-badge';

export interface CatalogItem {
  id: string;
  name: string;
  active: boolean;
}

/** An extra column: a header and what each item shows under it. */
export interface Column<T> {
  header: string;
  cell: (item: T) => ReactNode;
  /** Width from `md` (a CSS length or `fr`); default `1fr`. */
  width?: string;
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
  /** Names the table for assistive technology. */
  label: string;
  sections: Section<T>[];
  columns: Column<T>[];
  onEdit: (item: T) => void;
  onToggle: (item: T) => void;
}

/** Flattens the nested rows into the depth-tagged rows the `DataList` shows, parent first. */
function flatten<T>(rows: Row<T>[], depth = 0): DataRow<T>[] {
  return rows.flatMap(({ item, children }) => [
    { item, depth },
    ...(children ? flatten(children, depth + 1) : []),
  ]);
}

function toColumns<T extends CatalogItem>(columns: Column<T>[]): DataColumn<T>[] {
  return [
    { key: 'name', label: 'Nome', render: (item) => item.name, width: '1.6fr', wrap: true },
    ...columns.map((column) => ({
      key: column.header,
      label: column.header,
      render: column.cell,
      width: column.width,
      labelOnCard: true,
      wrap: true,
    })),
    {
      key: 'status',
      label: 'Situação',
      render: (item) => (
        <StatusBadge status={item.active ? 'active' : 'inactive'}>
          {item.active ? 'Ativo' : 'Inativo'}
        </StatusBadge>
      ),
      slot: 'badge',
      width: '5.5rem',
    },
  ];
}

const ACTIONS_WIDTH = '5.5rem';

/** Skeleton rows with the screen's own columns while the list loads. */
export function CatalogListSkeleton<T extends CatalogItem>({
  label,
  columns,
}: Pick<ListProps<T>, 'label' | 'columns'>) {
  return (
    <DataList<T>
      label={label}
      columns={toColumns(columns)}
      getKey={(item) => item.id}
      getLabel={(item) => item.name}
      actionsWidth={ACTIONS_WIDTH}
      actions={() => null}
      loading
    />
  );
}

/**
 * A catalog (categories, levels, disciplines…) as a `DataList`: the name, the screen's own
 * columns, the active/inactive badge and the Editar / Desativar (or Reativar) actions.
 */
export function CatalogList<T extends CatalogItem>({
  label,
  sections,
  columns,
  onEdit,
  onToggle,
}: ListProps<T>) {
  const dataSections: DataSection<T>[] = sections.map((section) => ({
    id: section.id,
    heading: section.heading,
    rows: flatten(section.rows),
  }));

  return (
    <DataList<T>
      label={label}
      columns={toColumns(columns)}
      sections={dataSections}
      getKey={(item) => item.id}
      getLabel={(item) => item.name}
      actionsWidth={ACTIONS_WIDTH}
      actions={(item) => (
        <>
          <RowAction
            label="Editar"
            ariaLabel={`Editar ${item.name}`}
            icon={Pencil}
            onClick={() => onEdit(item)}
          />
          <RowAction
            label={item.active ? 'Desativar' : 'Reativar'}
            ariaLabel={`${item.active ? 'Desativar' : 'Reativar'} ${item.name}`}
            icon={item.active ? Power : RotateCcw}
            onClick={() => onToggle(item)}
          />
        </>
      )}
    />
  );
}
