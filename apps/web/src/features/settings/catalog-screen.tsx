import { Inbox, Plus } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { ListEmptyState } from '@/components/ui/empty-state';
import { readApiError } from '@/features/auth/api-error';
import { CatalogList, type CatalogItem, type Column, type Section } from './catalog-list';
import { NO_ACCESS } from './labels';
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
    body = (
      <p role="status" className="text-sm text-muted-foreground">
        Carregando…
      </p>
    );
  } else {
    const sections = toSections(items.filter((item) => showInactive || item.active)).filter(
      (section) => section.rows.length > 0,
    );
    body =
      sections.length === 0 ? (
        <ListEmptyState
          icon={Inbox}
          title={emptyText}
          description="Use o botão de cadastro acima para incluir o primeiro."
          hasActiveFilters={!showInactive && items.length > 0}
          onClearFilters={() => setShowInactive(true)}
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
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold">{title}</h1>
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <Button className="w-full sm:w-auto" onClick={() => setOpen({ kind: 'form', item: null })}>
          <Plus aria-hidden="true" className="size-4" />
          {newLabel}
        </Button>
        <label className="flex min-h-11 items-center gap-3 text-base">
          <Checkbox checked={showInactive} onCheckedChange={setShowInactive} />
          Mostrar inativos
        </label>
      </div>
      {body}
      {open?.kind === 'form' && renderForm({ item: open.item, onClose: close })}
      {open?.kind === 'status' &&
        renderStatus({ item: open.item, status: open.status, onClose: close })}
    </div>
  );
}
