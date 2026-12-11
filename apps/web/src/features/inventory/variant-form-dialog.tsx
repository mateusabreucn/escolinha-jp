import {
  patchApiInventoryVariantsByIdMutation,
  postApiInventoryItemsByIdVariantsMutation,
  type InventoryVariant,
} from '@escolinha/api-client';
import {
  INVENTORY_VARIANT_LABEL_MAX_LENGTH,
  inventoryVariantCreateSchema,
} from '@escolinha/shared';
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { readApiError } from '@/features/auth/api-error';
import { DialogActions, FormError } from '@/features/groups/ui-parts';
import { inventoryUiError } from './labels';
import { useInvalidateInventory } from './use-invalidate-inventory';

function parseNonNegativeInt(raw: string): number {
  const trimmed = raw.trim();
  if (trimmed === '') return 0;
  if (!/^\d+$/.test(trimmed)) return Number.NaN;
  return Number.parseInt(trimmed, 10);
}

/** Dialog to create or edit a variant (label and minimum; quantity only on creation). */
export function VariantFormDialog({
  itemId,
  variant,
  onClose,
}: {
  itemId: string;
  variant: InventoryVariant | null;
  onClose: () => void;
}) {
  const invalidate = useInvalidateInventory();
  const [label, setLabel] = useState(variant?.label ?? '');
  const [quantity, setQuantity] = useState('0');
  const [minQuantity, setMinQuantity] = useState(variant ? String(variant.minQuantity) : '0');
  const [problem, setProblem] = useState<string | null>(null);

  const create = useMutation(postApiInventoryItemsByIdVariantsMutation());
  const update = useMutation(patchApiInventoryVariantsByIdMutation());

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    const trimmedLabel = label.trim();
    const parsedMin = parseNonNegativeInt(minQuantity);

    if (trimmedLabel === '') {
      setProblem('Informe o tamanho ou variação.');
      return;
    }
    if (Number.isNaN(parsedMin) || parsedMin < 0) {
      setProblem('Informe uma quantidade mínima válida.');
      return;
    }

    if (!variant) {
      const parsedQty = parseNonNegativeInt(quantity);
      if (Number.isNaN(parsedQty)) {
        setProblem('Informe a quantidade inicial com um número inteiro.');
        return;
      }
      const checked = inventoryVariantCreateSchema.safeParse({
        label: trimmedLabel,
        quantity: parsedQty,
        minQuantity: parsedMin,
      });
      if (!checked.success) {
        setProblem(checked.error.issues[0]?.message ?? 'Verifique os campos informados.');
        return;
      }
      setProblem(null);
      create.reset();
      create.mutate(
        { path: { id: itemId }, body: checked.data },
        {
          onSuccess: () => {
            void invalidate();
            onClose();
          },
        },
      );
      return;
    }

    if (trimmedLabel === '') {
      setProblem('Informe o tamanho ou variação.');
      return;
    }
    if (Number.isNaN(parsedMin) || parsedMin < 0) {
      setProblem('Informe uma quantidade mínima válida.');
      return;
    }

    const body: { label?: string; minQuantity?: number } = {};
    if (trimmedLabel !== variant.label) body.label = trimmedLabel;
    if (parsedMin !== variant.minQuantity) body.minQuantity = parsedMin;

    if (Object.keys(body).length === 0) {
      onClose();
      return;
    }

    setProblem(null);
    update.reset();
    update.mutate(
      { path: { id: variant.id }, body },
      {
        onSuccess: () => {
          void invalidate();
          onClose();
        },
      },
    );
  }

  const failure = create.error ?? update.error;
  const apiError = failure ? readApiError(failure) : null;
  const errorMessage =
    problem ??
    (apiError
      ? inventoryUiError(apiError.code)
      : failure
        ? 'Não foi possível salvar a variação. Tente novamente.'
        : null);

  return (
    <Dialog title={variant ? 'Editar variação' : 'Nova variação'} onClose={onClose}>
      <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
        {errorMessage && <FormError>{errorMessage}</FormError>}

        <div className="flex flex-col gap-1">
          <Label htmlFor="variant-form-label">Tamanho / variação</Label>
          <Input
            id="variant-form-label"
            autoComplete="off"
            placeholder="Ex.: P, M, Único"
            maxLength={INVENTORY_VARIANT_LABEL_MAX_LENGTH}
            value={label}
            onChange={(e) => setLabel(e.target.value)}
          />
        </div>

        {!variant && (
          <div className="flex flex-col gap-1">
            <Label htmlFor="variant-form-qty">Quantidade inicial</Label>
            <Input
              id="variant-form-qty"
              type="number"
              inputMode="numeric"
              min={0}
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
            />
          </div>
        )}

        <div className="flex flex-col gap-1">
          <Label htmlFor="variant-form-min">Quantidade mínima</Label>
          <Input
            id="variant-form-min"
            type="number"
            inputMode="numeric"
            min={0}
            value={minQuantity}
            onChange={(e) => setMinQuantity(e.target.value)}
          />
        </div>

        <DialogActions
          submitLabel="Salvar"
          pendingLabel="Salvando…"
          pending={create.isPending || update.isPending}
          onCancel={onClose}
        />
      </form>
    </Dialog>
  );
}
