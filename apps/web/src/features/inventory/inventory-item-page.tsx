import {
  deleteApiInventoryItemsByIdMutation,
  deleteApiInventoryVariantsByIdMutation,
  getApiInventoryItemsByIdOptions,
  postApiInventoryItemsByIdDeactivateMutation,
  postApiInventoryItemsByIdReactivateMutation,
  postApiInventoryVariantsByIdDeactivateMutation,
  postApiInventoryVariantsByIdReactivateMutation,
  type InventoryItem,
  type InventoryVariant,
} from '@escolinha/api-client';
import { isLowStock } from '@escolinha/shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import { ArrowLeft, ArrowLeftRight, Pencil, Plus, Power, PowerOff, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { Button } from '@/components/ui/button';
import { DataList, RowAction, type DataColumn } from '@/components/ui/data-list';
import { Dialog } from '@/components/ui/dialog';
import { readApiError } from '@/features/auth/api-error';
import { Badge, FormError, LoadingNote, RetryNote } from '@/features/groups/ui-parts';
import { InventoryGate } from './inventory-gate';
import { EditItemDialog } from './item-form-dialog';
import {
  INVENTORY_ITEM_LOAD_ERROR,
  INVENTORY_ITEM_NOT_FOUND,
  INVENTORY_NO_ACCESS,
  inventoryUiError,
} from './labels';
import { LendDialog } from './loan-dialogs';
import { MovementDialog } from './movement-dialog';
import { MovementsList } from './movements-tab';
import { useInvalidateInventory } from './use-invalidate-inventory';
import { VariantFormDialog } from './variant-form-dialog';

const backLinkClass =
  'flex min-h-11 items-center gap-2 self-start text-sm font-medium text-primary underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring';

function ConfirmActionDialog({
  title,
  description,
  confirmLabel,
  pendingLabel,
  run,
  onClose,
}: {
  title: string;
  description: string;
  confirmLabel: string;
  pendingLabel: string;
  run: () => Promise<unknown>;
  onClose: () => void;
}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function confirm() {
    setPending(true);
    setError(null);
    try {
      await run();
      onClose();
    } catch (err) {
      const apiErr = readApiError(err);
      setError(
        apiErr
          ? inventoryUiError(apiErr.code)
          : 'Não foi possível concluir a ação. Tente novamente.',
      );
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog title={title} role="alertdialog" onClose={onClose}>
      <div className="flex flex-col gap-4">
        <p className="text-sm text-muted-foreground">{description}</p>
        {error && <FormError>{error}</FormError>}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button type="button" variant="secondary" disabled={pending} onClick={onClose}>
            Cancelar
          </Button>
          <Button type="button" disabled={pending} onClick={() => void confirm()}>
            {pending ? pendingLabel : confirmLabel}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

const variantColumns: DataColumn<InventoryVariant>[] = [
  { key: 'label', label: 'Variação', width: '1.4fr', render: (variant) => variant.label },
  {
    key: 'quantity',
    label: 'Quantidade',
    width: '1fr',
    labelOnCard: true,
    render: (variant) => (
      <span className={isLowStock(variant) ? 'font-semibold text-danger' : 'font-semibold'}>
        {variant.quantity}
      </span>
    ),
  },
  {
    key: 'min',
    label: 'Mínimo',
    width: '1fr',
    labelOnCard: true,
    render: (variant) => String(variant.minQuantity),
  },
  {
    key: 'status',
    label: 'Situação',
    width: '9rem',
    slot: 'badge',
    render: (variant) => {
      const low = isLowStock(variant);
      return (
        <span className="flex flex-wrap gap-1.5">
          {low && <Badge tone="danger">Estoque baixo</Badge>}
          {!variant.active ? <Badge>Inativa</Badge> : !low && <span>Ativa</span>}
        </span>
      );
    },
  },
];

function ItemDetailScreen({ item }: { item: InventoryItem }) {
  const navigate = useNavigate();
  const invalidate = useInvalidateInventory();

  const [editingItem, setEditingItem] = useState(false);
  const [lendOpen, setLendOpen] = useState(false);
  const [confirmItemAction, setConfirmItemAction] = useState<
    'deactivate' | 'reactivate' | 'delete' | null
  >(null);
  const [variantDialog, setVariantDialog] = useState<
    { mode: 'create' } | { mode: 'edit'; variant: InventoryVariant } | null
  >(null);
  const [movementVariant, setMovementVariant] = useState<InventoryVariant | null>(null);
  const [confirmVariantAction, setConfirmVariantAction] = useState<{
    action: 'deactivate' | 'reactivate' | 'delete';
    variant: InventoryVariant;
  } | null>(null);

  const deactivateItem = useMutation(postApiInventoryItemsByIdDeactivateMutation());
  const reactivateItem = useMutation(postApiInventoryItemsByIdReactivateMutation());
  const deleteItem = useMutation(deleteApiInventoryItemsByIdMutation());
  const deactivateVariant = useMutation(postApiInventoryVariantsByIdDeactivateMutation());
  const reactivateVariant = useMutation(postApiInventoryVariantsByIdReactivateMutation());
  const deleteVariant = useMutation(deleteApiInventoryVariantsByIdMutation());

  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-col gap-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex flex-col gap-1">
            <h1 className="text-2xl font-semibold [overflow-wrap:anywhere]">{item.name}</h1>
            <p className="text-sm text-muted-foreground">{item.categoryName}</p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {item.loanable && <Badge tone="accent">Só empréstimo</Badge>}
            {!item.active && <Badge>Inativo</Badge>}
          </div>
        </div>

        {item.description && <p className="text-sm text-foreground">{item.description}</p>}

        <div className="flex flex-wrap gap-2">
          {item.loanable && item.active && item.variants.some((v) => v.active) && (
            <Button type="button" onClick={() => setLendOpen(true)}>
              Emprestar
            </Button>
          )}
          <Button type="button" variant="secondary" onClick={() => setEditingItem(true)}>
            Editar item
          </Button>
          {item.active ? (
            <Button
              type="button"
              variant="secondary"
              onClick={() => setConfirmItemAction('deactivate')}
            >
              Desativar item
            </Button>
          ) : (
            <Button
              type="button"
              variant="secondary"
              onClick={() => setConfirmItemAction('reactivate')}
            >
              Reativar item
            </Button>
          )}
          <Button type="button" variant="secondary" onClick={() => setConfirmItemAction('delete')}>
            Excluir item
          </Button>
        </div>
      </section>

      <section aria-labelledby="item-variants-heading" className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="item-variants-heading" className="text-lg font-semibold">
            Variações
          </h2>
          <Button type="button" onClick={() => setVariantDialog({ mode: 'create' })}>
            <Plus aria-hidden="true" className="size-4" />
            Nova variação
          </Button>
        </div>

        <DataList
          label="Variações"
          columns={variantColumns}
          items={item.variants}
          getKey={(variant) => variant.id}
          getLabel={(variant) => variant.label}
          actions={(variant) => (
            <>
              {variant.active && (
                <RowAction
                  label="Registrar movimentação"
                  ariaLabel={`Registrar movimentação de ${variant.label}`}
                  icon={ArrowLeftRight}
                  variant="primary"
                  onClick={() => setMovementVariant(variant)}
                />
              )}
              <RowAction
                label="Editar"
                ariaLabel={`Editar variação ${variant.label}`}
                icon={Pencil}
                onClick={() => setVariantDialog({ mode: 'edit', variant })}
              />
              <RowAction
                label={variant.active ? 'Desativar' : 'Reativar'}
                ariaLabel={`${variant.active ? 'Desativar' : 'Reativar'} variação ${variant.label}`}
                icon={variant.active ? PowerOff : Power}
                onClick={() =>
                  setConfirmVariantAction({
                    action: variant.active ? 'deactivate' : 'reactivate',
                    variant,
                  })
                }
              />
              <RowAction
                label="Excluir"
                ariaLabel={`Excluir variação ${variant.label}`}
                icon={Trash2}
                onClick={() => setConfirmVariantAction({ action: 'delete', variant })}
              />
            </>
          )}
        />
      </section>

      <section aria-labelledby="item-movements-heading" className="flex flex-col gap-3">
        <h2 id="item-movements-heading" className="text-lg font-semibold">
          Movimentações
        </h2>
        <MovementsList fixedItemId={item.id} />
      </section>

      {editingItem && <EditItemDialog item={item} onClose={() => setEditingItem(false)} />}

      {lendOpen && <LendDialog fixedItem={item} onClose={() => setLendOpen(false)} />}

      {variantDialog && (
        <VariantFormDialog
          itemId={item.id}
          variant={variantDialog.mode === 'edit' ? variantDialog.variant : null}
          onClose={() => setVariantDialog(null)}
        />
      )}

      {movementVariant && (
        <MovementDialog
          item={item}
          variant={movementVariant}
          onClose={() => setMovementVariant(null)}
        />
      )}

      {confirmItemAction === 'deactivate' && (
        <ConfirmActionDialog
          title={`Desativar ${item.name}?`}
          description="O item deixará de aparecer nas listas de ativos, mas o histórico será mantido."
          confirmLabel="Desativar"
          pendingLabel="Desativando…"
          run={async () => {
            await deactivateItem.mutateAsync({ path: { id: item.id } });
            await invalidate();
          }}
          onClose={() => setConfirmItemAction(null)}
        />
      )}

      {confirmItemAction === 'reactivate' && (
        <ConfirmActionDialog
          title={`Reativar ${item.name}?`}
          description="O item voltará a aparecer como ativo no estoque."
          confirmLabel="Reativar"
          pendingLabel="Reativando…"
          run={async () => {
            await reactivateItem.mutateAsync({ path: { id: item.id } });
            await invalidate();
          }}
          onClose={() => setConfirmItemAction(null)}
        />
      )}

      {confirmItemAction === 'delete' && (
        <ConfirmActionDialog
          title={`Excluir ${item.name}?`}
          description="Só é possível excluir um item que nunca teve movimentações registradas."
          confirmLabel="Excluir"
          pendingLabel="Excluindo…"
          run={async () => {
            await deleteItem.mutateAsync({ path: { id: item.id } });
            await invalidate();
            await navigate('/estoque', { replace: true });
          }}
          onClose={() => setConfirmItemAction(null)}
        />
      )}

      {confirmVariantAction && confirmVariantAction.action === 'deactivate' && (
        <ConfirmActionDialog
          title={`Desativar variação ${confirmVariantAction.variant.label}?`}
          description="Variações inativas não aceitam novas movimentações nem empréstimos."
          confirmLabel="Desativar"
          pendingLabel="Desativando…"
          run={async () => {
            await deactivateVariant.mutateAsync({
              path: { id: confirmVariantAction.variant.id },
            });
            await invalidate();
          }}
          onClose={() => setConfirmVariantAction(null)}
        />
      )}

      {confirmVariantAction && confirmVariantAction.action === 'reactivate' && (
        <ConfirmActionDialog
          title={`Reativar variação ${confirmVariantAction.variant.label}?`}
          description="A variação voltará a aceitar movimentações e empréstimos."
          confirmLabel="Reativar"
          pendingLabel="Reativando…"
          run={async () => {
            await reactivateVariant.mutateAsync({
              path: { id: confirmVariantAction.variant.id },
            });
            await invalidate();
          }}
          onClose={() => setConfirmVariantAction(null)}
        />
      )}

      {confirmVariantAction && confirmVariantAction.action === 'delete' && (
        <ConfirmActionDialog
          title={`Excluir variação ${confirmVariantAction.variant.label}?`}
          description="Só é possível excluir uma variação sem movimentações e quando o item tiver mais de uma."
          confirmLabel="Excluir"
          pendingLabel="Excluindo…"
          run={async () => {
            await deleteVariant.mutateAsync({ path: { id: confirmVariantAction.variant.id } });
            await invalidate();
          }}
          onClose={() => setConfirmVariantAction(null)}
        />
      )}
    </div>
  );
}

function LoadInventoryItem({ id }: { id: string }) {
  const query = useQuery({
    ...getApiInventoryItemsByIdOptions({ path: { id } }),
    retry: false,
  });

  if (query.isPending) return <LoadingNote />;
  if (query.isError) {
    const code = readApiError(query.error)?.code;
    if (code === 'not_found') return <p>{INVENTORY_ITEM_NOT_FOUND}</p>;
    if (code === 'forbidden') return <p>{INVENTORY_NO_ACCESS}</p>;
    return <RetryNote message={INVENTORY_ITEM_LOAD_ERROR} onRetry={() => void query.refetch()} />;
  }

  return <ItemDetailScreen item={query.data} />;
}

/** `/estoque/itens/:id` — staff-only item detail, variants, movement recording, and ledger. */
export function InventoryItemPage() {
  const { id } = useParams();

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-4">
      <Link to="/estoque" className={backLinkClass}>
        <ArrowLeft aria-hidden="true" className="size-4" />
        Voltar ao estoque
      </Link>
      <InventoryGate>
        {id ? <LoadInventoryItem id={id} /> : <p>{INVENTORY_ITEM_NOT_FOUND}</p>}
      </InventoryGate>
    </div>
  );
}
