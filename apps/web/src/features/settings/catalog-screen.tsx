import { Inbox, Plus } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { ListEmptyState } from '@/components/ui/empty-state';
import { Page } from '@/components/ui/page';
import { readApiError } from '@/features/auth/api-error';
import {
  CatalogList,
  CatalogListSkeleton,
  type CatalogItem,
  type Column,
  type Section,
} from './catalog-list';
import { BACK_TO_SETTINGS, NO_ACCESS } from './labels';
import type { StatusKind } from './status-dialog';

/** The part of a TanStack Query result the screen needs. Screens that read two lists combine them. */
export interface ListState {
  isPending: boolean;
  isError: boolean;
  error: unknown;
  refetch: () => void;
}

type Open<T> = { kind: 'form'; item: T | null } | { kind: 'status'; item: T; status: StatusKind };

interface Props<T extends CatalogItem> {
  title: string;
  /** "Nova categoria": the create button's label. */
  newLabel: string;
  /** "Nenhuma categoria cadastrada.": shown when no item is visible. */
  emptyText: string;
  /** "Não foi possível carregar as categorias." */
  errorText: string;
  state: ListState;
  items: T[] | undefined;
  /** Turns the visible items (inactive ones already filtered) into the rows to show. */
  toSections: (visible: T[]) => Section<T>[];
  columns: Column<T>[];
  /** The create (`item` is null) or edit form, as a dialog. */
  renderForm: (props: { item: T | null; onClose: () => void }) => ReactNode;
  renderStatus: (props: { item: T; status: StatusKind; onClose: () => void }) => ReactNode;
}

/**
 * The shared screen of a catalog: title, create button, "Mostrar inativos", the list with its
 * loading, empty, error and no-permission states, and the dialogs of one open action at a time.
 */
export function CatalogScreen<T extends CatalogItem>({
  title,
  newLabel,
  emptyText,
  errorText,
  state,
  items,
  toSections,
  columns,
  renderForm,
  renderStatus,
}: Props<T>) {
  const [showInactive, setShowInactive] = useState(false);
  const [open, setOpen] = useState<Open<T> | null>(null);
  const close = () => setOpen(null);

  // Catalogs are open only to who manages them.
  const createButton = (
    <Button onClick={() => setOpen({ kind: 'form', item: null })}>
      <Plus aria-hidden="true" className="size-4" />
      {newLabel}
    </Button>
  );

  let body: ReactNode;
  if (state.isError) {
    body =
      readApiError(state.error)?.code === 'forbidden' ? (
        <p>{NO_ACCESS}</p>
      ) : (
        <div role="alert" className="flex flex-col items-start gap-3">
          <p>{errorText}</p>
          <Button variant="secondary" onClick={() => state.refetch()}>
            Tentar novamente
          </Button>
        </div>
      );
  } else if (state.isPending || !items) {
    body = <CatalogListSkeleton<T> label={title} columns={columns} />;
  } else {
    const sections = toSections(items.filter((item) => showInactive || item.active)).filter(
      (section) => section.rows.length > 0,
    );
    body =
      sections.length === 0 ? (
        <ListEmptyState
          icon={Inbox}
          title={emptyText}
          hasActiveFilters={!showInactive && items.length > 0}
          onClearFilters={() => setShowInactive(true)}
          description={`Crie o primeiro item em “${newLabel}”, no alto da página.`}
        />
      ) : (
        <CatalogList
          label={title}
          sections={sections}
          columns={columns}
          onEdit={(item) => setOpen({ kind: 'form', item })}
          onToggle={(item) =>
            setOpen({ kind: 'status', item, status: item.active ? 'deactivate' : 'reactivate' })
          }
        />
      );
  }

  return (
    <Page
      title={title}
      back={BACK_TO_SETTINGS}
      actions={createButton}
      toolbar={
        <label className="flex min-h-11 items-center gap-3 text-base md:min-h-control md:text-sm">
          <Checkbox checked={showInactive} onCheckedChange={setShowInactive} />
          Mostrar inativos
        </label>
      }
    >
      {body}
      {open?.kind === 'form' && renderForm({ item: open.item, onClose: close })}
      {open?.kind === 'status' &&
        renderStatus({ item: open.item, status: open.status, onClose: close })}
    </Page>
  );
}
