import {
  getApiCatalogsInventoryCategoriesOptions,
  patchApiInventoryItemsByIdMutation,
  postApiInventoryItemsMutation,
  type InventoryItem,
} from '@escolinha/api-client';
import {
  INVENTORY_ITEM_DESCRIPTION_MAX_LENGTH,
  INVENTORY_ITEM_NAME_MAX_LENGTH,
  INVENTORY_VARIANT_LABEL_MAX_LENGTH,
  inventoryItemCreateSchema,
} from '@escolinha/shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { readApiError } from '@/features/auth/api-error';
import { DialogActions, FormError } from '@/features/groups/ui-parts';
import { inventoryUiError } from './labels';
import { useInvalidateInventory } from './use-invalidate-inventory';

interface VariantDraft {
  key: number;
  label: string;
  quantity: string;
  minQuantity: string;
}

function parseNonNegativeInt(raw: string): number {
  const trimmed = raw.trim();
  if (trimmed === '') return 0;
  if (!/^\d+$/.test(trimmed)) return Number.NaN;
  return Number.parseInt(trimmed, 10);
}

/** Dialog to create an inventory item with its initial variants (M8-D16). */
export function NewItemDialog({ onClose }: { onClose: () => void }) {
  const invalidate = useInvalidateInventory();
  const categories = useQuery({
    ...getApiCatalogsInventoryCategoriesOptions(),
    retry: false,
  });
  const activeCategories = (categories.data ?? []).filter((c) => c.active);

  const [categoryId, setCategoryId] = useState('');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [loanable, setLoanable] = useState(false);
  const [variants, setVariants] = useState<VariantDraft[]>([
    { key: 1, label: '', quantity: '0', minQuantity: '0' },
  ]);
  const [nextKey, setNextKey] = useState(2);
  const [problem, setProblem] = useState<string | null>(null);

  const create = useMutation(postApiInventoryItemsMutation());

  function addVariant() {
    setVariants((prev) => [...prev, { key: nextKey, label: '', quantity: '0', minQuantity: '0' }]);
    setNextKey((k) => k + 1);
  }

  function removeVariant(key: number) {
    setVariants((prev) => (prev.length > 1 ? prev.filter((v) => v.key !== key) : prev));
  }

  function updateVariant(key: number, patch: Partial<Omit<VariantDraft, 'key'>>) {
    setVariants((prev) => prev.map((v) => (v.key === key ? { ...v, ...patch } : v)));
  }

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    const selectedCategory = categoryId || activeCategories[0]?.id || '';
    if (!selectedCategory) {
      setProblem('Selecione uma categoria de estoque.');
      return;
    }

    const trimmedName = name.trim();
    if (trimmedName === '') {
      setProblem('Informe o nome do item.');
      return;
    }

    const parsedVariants = variants.map((v) => ({
      label: v.label.trim(),
      quantity: parseNonNegativeInt(v.quantity),
      minQuantity: parseNonNegativeInt(v.minQuantity),
    }));

    for (const v of parsedVariants) {
      if (v.label === '') {
        setProblem('Informe o tamanho ou variação.');
        return;
      }
      if (Number.isNaN(v.quantity)) {
        setProblem('Informe a quantidade inicial com um número inteiro.');
        return;
      }
      if (Number.isNaN(v.minQuantity)) {
        setProblem('Informe a quantidade mínima com um número inteiro.');
        return;
      }
    }

    const trimmedDesc = description.trim();
    const candidate = {
      categoryId: selectedCategory,
      name: trimmedName,
      ...(trimmedDesc !== '' && { description: trimmedDesc }),
      loanable,
      variants: parsedVariants,
    };

    const checked = inventoryItemCreateSchema.safeParse(candidate);
    if (!checked.success) {
      setProblem(checked.error.issues[0]?.message ?? 'Verifique os campos informados.');
      return;
    }

    setProblem(null);
    create.reset();
    create.mutate(
      {
        body: {
          categoryId: checked.data.categoryId,
          name: checked.data.name,
          ...(checked.data.description !== undefined && { description: checked.data.description }),
          loanable: checked.data.loanable,
          variants: checked.data.variants,
        },
      },
      {
        onSuccess: () => {
          void invalidate();
          onClose();
        },
      },
    );
  }

  const apiError = create.error ? readApiError(create.error) : null;
  const errorMessage =
    problem ??
    (apiError
      ? inventoryUiError(apiError.code)
      : create.isError
        ? 'Não foi possível criar o item. Tente novamente.'
        : null);

  return (
    <Dialog title="Novo item" onClose={onClose}>
      <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
        {errorMessage && <FormError>{errorMessage}</FormError>}

        <div className="flex flex-col gap-1">
          <Label htmlFor="new-item-category">Categoria</Label>
          <Select
            id="new-item-category"
            value={categoryId || activeCategories[0]?.id || ''}
            onChange={(e) => setCategoryId(e.target.value)}
            disabled={categories.isPending}
          >
            {activeCategories.length === 0 && <option value="">Nenhuma categoria ativa</option>}
            {activeCategories.map((cat) => (
              <option key={cat.id} value={cat.id}>
                {cat.name}
              </option>
            ))}
          </Select>
        </div>

        <div className="flex flex-col gap-1">
          <Label htmlFor="new-item-name">Nome</Label>
          <Input
            id="new-item-name"
            autoComplete="off"
            maxLength={INVENTORY_ITEM_NAME_MAX_LENGTH}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </div>

        <div className="flex flex-col gap-1">
          <Label htmlFor="new-item-description">Descrição (opcional)</Label>
          <textarea
            id="new-item-description"
            rows={2}
            maxLength={INVENTORY_ITEM_DESCRIPTION_MAX_LENGTH}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            className="w-full rounded-md border border-border bg-background px-3 py-2 text-base focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          />
        </div>

        <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm font-medium">
          <input
            type="checkbox"
            checked={loanable}
            onChange={(e) => setLoanable(e.target.checked)}
            className="size-4 accent-primary"
          />
          <span>Só empréstimo</span>
        </label>

        <div className="flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm font-semibold">Variações</span>
            <Button type="button" variant="secondary" onClick={addVariant}>
              <Plus aria-hidden="true" className="size-4" />
              Adicionar variação
            </Button>
          </div>

          {variants.map((variant, index) => {
            const num = index + 1;
            return (
              <div
                key={variant.key}
                className="flex flex-col gap-2 rounded-md border border-border p-3"
              >
                <div className="flex items-end gap-2">
                  <div className="flex flex-1 flex-col gap-1">
                    <Label htmlFor={`variant-label-${variant.key}`}>
                      {`Tamanho / variação ${num}`}
                    </Label>
                    <Input
                      id={`variant-label-${variant.key}`}
                      autoComplete="off"
                      placeholder="Ex.: P, M, Único"
                      maxLength={INVENTORY_VARIANT_LABEL_MAX_LENGTH}
                      value={variant.label}
                      onChange={(e) => updateVariant(variant.key, { label: e.target.value })}
                    />
                  </div>
                  {variants.length > 1 && (
                    <Button
                      type="button"
                      variant="secondary"
                      aria-label={`Remover variação ${num}`}
                      onClick={() => removeVariant(variant.key)}
                    >
                      <Trash2 aria-hidden="true" className="size-4" />
                    </Button>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div className="flex flex-col gap-1">
                    <Label htmlFor={`variant-qty-${variant.key}`}>
                      {`Quantidade inicial ${num}`}
                    </Label>
                    <Input
                      id={`variant-qty-${variant.key}`}
                      type="number"
                      inputMode="numeric"
                      min={0}
                      value={variant.quantity}
                      onChange={(e) => updateVariant(variant.key, { quantity: e.target.value })}
                    />
                  </div>
                  <div className="flex flex-col gap-1">
                    <Label htmlFor={`variant-min-${variant.key}`}>
                      {`Quantidade mínima ${num}`}
                    </Label>
                    <Input
                      id={`variant-min-${variant.key}`}
                      type="number"
                      inputMode="numeric"
                      min={0}
                      value={variant.minQuantity}
                      onChange={(e) => updateVariant(variant.key, { minQuantity: e.target.value })}
                    />
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        <DialogActions
          submitLabel="Salvar"
          pendingLabel="Salvando…"
          pending={create.isPending}
          onCancel={onClose}
        />
      </form>
    </Dialog>
  );
}

/** Dialog to edit an existing inventory item's metadata (M8-D16). */
export function EditItemDialog({ item, onClose }: { item: InventoryItem; onClose: () => void }) {
  const invalidate = useInvalidateInventory();
  const categories = useQuery({
    ...getApiCatalogsInventoryCategoriesOptions({ query: { includeInactive: 'true' } }),
    retry: false,
  });
  // Keep active categories plus the item's current category if it was deactivated.
  const selectableCategories = (categories.data ?? []).filter(
    (c) => c.active || c.id === item.categoryId,
  );

  const [categoryId, setCategoryId] = useState(item.categoryId);
  const [name, setName] = useState(item.name);
  const [description, setDescription] = useState(item.description ?? '');
  const [loanable, setLoanable] = useState(item.loanable);
  const [problem, setProblem] = useState<string | null>(null);

  const update = useMutation(patchApiInventoryItemsByIdMutation());

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    const trimmedName = name.trim();
    const trimmedDesc = description.trim() === '' ? null : description.trim();
    if (trimmedName === '') {
      setProblem('Informe o nome do item.');
      return;
    }

    const body: {
      categoryId?: string;
      name?: string;
      description?: string | null;
      loanable?: boolean;
    } = {};
    if (categoryId !== item.categoryId) body.categoryId = categoryId;
    if (trimmedName !== item.name) body.name = trimmedName;
    if (trimmedDesc !== item.description) body.description = trimmedDesc;
    if (loanable !== item.loanable) body.loanable = loanable;

    if (Object.keys(body).length === 0) {
      onClose();
      return;
    }

    setProblem(null);
    update.reset();
    update.mutate(
      { path: { id: item.id }, body },
      {
        onSuccess: () => {
          void invalidate();
          onClose();
        },
      },
    );
  }

  const apiError = update.error ? readApiError(update.error) : null;
  const errorMessage =
    problem ??
    (apiError
      ? inventoryUiError(apiError.code)
      : update.isError
        ? 'Não foi possível salvar as alterações. Tente novamente.'
        : null);

  return (
    <Dialog title="Editar item" onClose={onClose}>
      <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
        {errorMessage && <FormError>{errorMessage}</FormError>}

        <div className="flex flex-col gap-1">
          <Label htmlFor="edit-item-category">Categoria</Label>
          <Select
            id="edit-item-category"
            value={categoryId}
            onChange={(e) => setCategoryId(e.target.value)}
            disabled={categories.isPending}
          >
            {selectableCategories.map((cat) => (
              <option key={cat.id} value={cat.id}>
                {cat.active ? cat.name : `${cat.name} (inativa)`}
              </option>
            ))}
          </Select>
        </div>

        <div className="flex flex-col gap-1">
          <Label htmlFor="edit-item-name">Nome</Label>
          <Input
            id="edit-item-name"
            autoComplete="off"
            maxLength={INVENTORY_ITEM_NAME_MAX_LENGTH}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </div>

        <div className="flex flex-col gap-1">
          <Label htmlFor="edit-item-description">Descrição (opcional)</Label>
          <textarea
            id="edit-item-description"
            rows={2}
            maxLength={INVENTORY_ITEM_DESCRIPTION_MAX_LENGTH}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            className="w-full rounded-md border border-border bg-background px-3 py-2 text-base focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          />
        </div>

        <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm font-medium">
          <input
            type="checkbox"
            checked={loanable}
            onChange={(e) => setLoanable(e.target.checked)}
            className="size-4 accent-primary"
          />
          <span>Só empréstimo</span>
        </label>

        <DialogActions
          submitLabel="Salvar"
          pendingLabel="Salvando…"
          pending={update.isPending}
          onCancel={onClose}
        />
      </form>
    </Dialog>
  );
}
