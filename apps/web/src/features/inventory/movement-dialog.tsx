import {
  postApiInventoryVariantsByIdMovementsMutation,
  type InventoryItem,
  type InventoryVariant,
} from '@escolinha/api-client';
import {
  STOCK_MOVEMENT_NOTE_MAX_LENGTH,
  inventoryErrorLabel,
  movementAllowed,
  stockMovementBodySchema,
  stockMovementKindLabels,
  stockMovementReasonLabels,
  type StockMovementReason,
} from '@escolinha/shared';
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { readApiError } from '@/features/auth/api-error';
import { DialogActions, FormError } from '@/features/groups/ui-parts';
import {
  MANUAL_MOVEMENT_KINDS,
  allowedManualReasons,
  inventoryUiError,
  type ManualMovementKind,
} from './labels';
import { useInvalidateInventory } from './use-invalidate-inventory';

/**
 * Dialog to record a manual stock movement (`in`, `out`, `adjustment`) for a variant (M8-D17).
 * - Never offers `return`, `delivery`, or `loan_return`.
 * - Never offers `used` when `item.loanable === true`.
 * - Blocks `correction` without a note on the client.
 * - Maps API errors (`insufficient_stock`, `note_required`, etc.) to pt-BR on the relevant field.
 */
export function MovementDialog({
  item,
  variant,
  onClose,
}: {
  item: InventoryItem;
  variant: InventoryVariant;
  onClose: () => void;
}) {
  const invalidate = useInvalidateInventory();
  const [kind, setKind] = useState<ManualMovementKind>('in');
  const reasons = allowedManualReasons(kind, item.loanable);
  const [reason, setReason] = useState<StockMovementReason>(reasons[0] ?? 'purchase');
  const [quantityRaw, setQuantityRaw] = useState('');
  const [note, setNote] = useState('');
  const [quantityError, setQuantityError] = useState<string | null>(null);
  const [noteError, setNoteError] = useState<string | null>(null);
  const [generalError, setGeneralError] = useState<string | null>(null);

  const record = useMutation(postApiInventoryVariantsByIdMovementsMutation());

  function handleKindChange(nextKind: ManualMovementKind) {
    setKind(nextKind);
    const nextReasons = allowedManualReasons(nextKind, item.loanable);
    setReason(nextReasons[0] ?? 'other');
    setQuantityError(null);
    setNoteError(null);
    setGeneralError(null);
    record.reset();
  }

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setQuantityError(null);
    setNoteError(null);
    setGeneralError(null);
    record.reset();

    const trimmedQty = quantityRaw.trim();
    const parsedQty = /^-?\d+$/.test(trimmedQty) ? Number.parseInt(trimmedQty, 10) : Number.NaN;
    const trimmedNote = note.trim();

    if (Number.isNaN(parsedQty)) {
      setQuantityError('Informe uma quantidade válida.');
      return;
    }

    const allowed = movementAllowed(
      kind,
      reason,
      { loanable: item.loanable },
      { note: trimmedNote },
    );
    if (!allowed.ok) {
      if (allowed.code === 'note_required') {
        setNoteError(inventoryErrorLabel('note_required'));
      } else {
        setGeneralError(inventoryErrorLabel(allowed.code));
      }
      return;
    }

    const parsed = stockMovementBodySchema.safeParse({
      kind,
      reason,
      quantity: parsedQty,
      ...(trimmedNote !== '' && { note: trimmedNote }),
    });

    if (!parsed.success) {
      const qtyIssue = parsed.error.issues.find((i) => i.path[0] === 'quantity');
      const noteIssue = parsed.error.issues.find((i) => i.path[0] === 'note');
      if (qtyIssue) setQuantityError(qtyIssue.message);
      if (noteIssue) setNoteError(noteIssue.message);
      if (!qtyIssue && !noteIssue) {
        setGeneralError(parsed.error.issues[0]?.message ?? 'Verifique os campos informados.');
      }
      return;
    }

    record.mutate(
      {
        path: { id: variant.id },
        body: {
          kind: parsed.data.kind,
          reason: parsed.data.reason,
          quantity: parsed.data.quantity,
          ...(parsed.data.note !== undefined && { note: parsed.data.note }),
        },
      },
      {
        onSuccess: () => {
          void invalidate();
          onClose();
        },
        onError: (error) => {
          const apiErr = readApiError(error);
          if (!apiErr) {
            setGeneralError('Não foi possível registrar a movimentação. Tente novamente.');
            return;
          }
          const msg = inventoryUiError(apiErr.code);
          if (apiErr.code === 'insufficient_stock') {
            setQuantityError(msg);
          } else if (apiErr.code === 'note_required') {
            setNoteError(msg);
          } else {
            setGeneralError(msg);
          }
        },
      },
    );
  }

  const quantityDescribedBy = [
    kind === 'adjustment' ? 'movement-qty-hint' : null,
    quantityError ? 'movement-qty-error' : null,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <Dialog title="Registrar movimentação" onClose={onClose}>
      <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
        <p className="text-sm text-muted-foreground">
          {`${item.name} · ${variant.label} · Saldo atual: ${variant.quantity}`}
        </p>

        {generalError && <FormError>{generalError}</FormError>}

        <div className="flex flex-col gap-1">
          <Label htmlFor="movement-kind">Tipo</Label>
          <Select
            id="movement-kind"
            value={kind}
            onChange={(e) => handleKindChange(e.target.value as ManualMovementKind)}
          >
            {MANUAL_MOVEMENT_KINDS.map((k) => (
              <option key={k} value={k}>
                {stockMovementKindLabels[k]}
              </option>
            ))}
          </Select>
        </div>

        <div className="flex flex-col gap-1">
          <Label htmlFor="movement-reason">Motivo</Label>
          <Select
            id="movement-reason"
            value={reason}
            onChange={(e) => setReason(e.target.value as StockMovementReason)}
          >
            {reasons.map((r) => (
              <option key={r} value={r}>
                {stockMovementReasonLabels[r]}
              </option>
            ))}
          </Select>
        </div>

        <div className="flex flex-col gap-1">
          <Label htmlFor="movement-quantity">Quantidade</Label>
          <Input
            id="movement-quantity"
            type="number"
            inputMode={kind === 'adjustment' ? 'text' : 'numeric'}
            min={kind === 'adjustment' ? undefined : 1}
            aria-invalid={quantityError ? 'true' : undefined}
            aria-describedby={quantityDescribedBy || undefined}
            value={quantityRaw}
            onChange={(e) => {
              setQuantityRaw(e.target.value);
              if (quantityError) setQuantityError(null);
            }}
          />
          {kind === 'adjustment' && (
            <p id="movement-qty-hint" className="text-xs text-muted-foreground">
              Use número positivo para somar ou negativo para subtrair.
            </p>
          )}
          {quantityError && (
            <p id="movement-qty-error" role="alert" className="text-sm font-medium text-danger">
              {quantityError}
            </p>
          )}
        </div>

        <div className="flex flex-col gap-1">
          <Label htmlFor="movement-note">Observação</Label>
          <Input
            id="movement-note"
            autoComplete="off"
            maxLength={STOCK_MOVEMENT_NOTE_MAX_LENGTH}
            required={reason === 'correction'}
            aria-invalid={noteError ? 'true' : undefined}
            aria-describedby={noteError ? 'movement-note-error' : undefined}
            placeholder={
              reason === 'correction' ? 'Obrigatória para correção de estoque' : 'Opcional'
            }
            value={note}
            onChange={(e) => {
              setNote(e.target.value);
              if (noteError) setNoteError(null);
            }}
          />
          {noteError && (
            <p id="movement-note-error" role="alert" className="text-sm font-medium text-danger">
              {noteError}
            </p>
          )}
        </div>

        <DialogActions
          submitLabel="Registrar"
          pendingLabel="Registrando…"
          pending={record.isPending}
          onCancel={onClose}
        />
      </form>
    </Dialog>
  );
}
