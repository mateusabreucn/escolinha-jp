import {
  getApiAthletesPickerOptions,
  getApiInventoryItemsOptions,
  postApiLoansByIdLostMutation,
  postApiLoansByIdReturnMutation,
  postApiLoansMutation,
  type InventoryItem,
} from '@escolinha/api-client';
import {
  LOAN_MAX_QUANTITY,
  LOAN_MIN_QUANTITY,
  LOAN_NOTE_MAX_LENGTH,
  inventoryErrorLabel,
} from '@escolinha/shared';
import { keepPreviousData, useMutation, useQuery } from '@tanstack/react-query';
import { useEffect, useState, type FormEvent } from 'react';
import { DateField } from '@/components/ui/date-field';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { readApiError } from '@/features/auth/api-error';
import { DialogActions, FormError, RetryNote } from '@/features/groups/ui-parts';
import { todayInBrazil } from '@/lib/format-day';
import { INVENTORY_LOAD_ERROR, inventoryUiError } from './labels';
import { useInvalidateInventory } from './use-invalidate-inventory';

function useDebounced(value: string, delayMs: number): string {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const id = window.setTimeout(() => setDebounced(value), delayMs);
    return () => window.clearTimeout(id);
  }, [value, delayMs]);
  return debounced;
}

export interface LoanActionTarget {
  id: string;
  itemName: string;
  variantLabel: string;
  athleteName?: string;
  quantity: number;
  returnedQuantity: number;
  lostQuantity: number;
  outstandingQuantity: number;
}

interface VariantOption {
  id: string;
  label: string;
}

function parsePositiveInt(raw: string): number | null {
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const parsed = Number.parseInt(trimmed, 10);
  return Number.isSafeInteger(parsed) ? parsed : null;
}

function buildVariantOptions(items: readonly InventoryItem[]): VariantOption[] {
  const options: VariantOption[] = [];
  for (const item of items) {
    if (!item.active || !item.loanable) continue;
    for (const variant of item.variants) {
      if (!variant.active) continue;
      options.push({
        id: variant.id,
        label: `${item.name} — ${variant.label} (disponível: ${variant.quantity})`,
      });
    }
  }
  return options;
}

/**
 * Dialog to lend a uniform variant to an athlete (`POST /api/loans`, M8-D18).
 * - Lists only active variants of active loanable items.
 * - Uses `/api/athletes/picker` (active and on-leave athletes) unless `fixedAthlete` is provided.
 * - Validates every field in pt-BR before submitting and maps API refusals next to the field.
 */
export function LendDialog({
  fixedAthlete,
  fixedItem,
  initialVariantId,
  onClose,
}: {
  fixedAthlete?: { id: string; fullName: string };
  fixedItem?: InventoryItem;
  initialVariantId?: string;
  onClose: () => void;
}) {
  const invalidate = useInvalidateInventory();
  const [athleteSearch, setAthleteSearch] = useState('');
  const athleteTerm = useDebounced(athleteSearch.trim(), 200);
  const [selectedAthlete, setSelectedAthlete] = useState<{ id: string; fullName: string } | null>(
    fixedAthlete ?? null,
  );
  const [variantId, setVariantId] = useState(initialVariantId ?? '');
  const [quantityRaw, setQuantityRaw] = useState('1');
  const [lentOn, setLentOn] = useState('');
  const [note, setNote] = useState('');

  const [athleteError, setAthleteError] = useState<string | null>(null);
  const [variantError, setVariantError] = useState<string | null>(null);
  const [quantityError, setQuantityError] = useState<string | null>(null);
  const [lentOnError, setLentOnError] = useState<string | null>(null);
  const [noteError, setNoteError] = useState<string | null>(null);
  const [generalError, setGeneralError] = useState<string | null>(null);

  const athletesQuery = useQuery({
    ...getApiAthletesPickerOptions({
      query: {
        page: 1,
        pageSize: 100,
        ...(athleteTerm !== '' && { search: athleteTerm }),
      },
    }),
    enabled: fixedAthlete === undefined,
    placeholderData: keepPreviousData,
    retry: false,
  });

  const itemsQuery = useQuery({
    ...getApiInventoryItemsOptions({ query: { active: 'true' } }),
    enabled: fixedItem === undefined,
    retry: false,
  });

  const fetchedAthletes = athletesQuery.data?.athletes ?? [];
  const athleteOptions =
    selectedAthlete !== null && !fetchedAthletes.some((a) => a.id === selectedAthlete.id)
      ? [selectedAthlete, ...fetchedAthletes]
      : fetchedAthletes;

  const variantOptions: VariantOption[] =
    fixedItem !== undefined
      ? buildVariantOptions([fixedItem])
      : buildVariantOptions(itemsQuery.data ?? []);

  const lend = useMutation(postApiLoansMutation());

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setAthleteError(null);
    setVariantError(null);
    setQuantityError(null);
    setLentOnError(null);
    setNoteError(null);
    setGeneralError(null);
    lend.reset();

    let hasError = false;
    const chosenAthleteId = fixedAthlete?.id ?? selectedAthlete?.id ?? '';
    if (chosenAthleteId === '') {
      setAthleteError('Selecione um atleta.');
      hasError = true;
    }

    if (variantId === '') {
      setVariantError('Selecione um item e tamanho.');
      hasError = true;
    }

    const parsedQty = parsePositiveInt(quantityRaw);
    if (parsedQty === null) {
      setQuantityError('Informe uma quantidade válida.');
      hasError = true;
    } else if (parsedQty < LOAN_MIN_QUANTITY || parsedQty > LOAN_MAX_QUANTITY) {
      setQuantityError(
        `A quantidade deve estar entre ${LOAN_MIN_QUANTITY} e ${LOAN_MAX_QUANTITY}.`,
      );
      hasError = true;
    }

    const trimmedLentOn = lentOn.trim();
    if (trimmedLentOn !== '') {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmedLentOn)) {
        setLentOnError('Informe uma data válida.');
        hasError = true;
      } else if (trimmedLentOn > todayInBrazil()) {
        setLentOnError('A data do empréstimo não pode estar no futuro.');
        hasError = true;
      }
    }

    const trimmedNote = note.trim();
    if (trimmedNote.length > LOAN_NOTE_MAX_LENGTH) {
      setNoteError(`A observação deve ter no máximo ${LOAN_NOTE_MAX_LENGTH} caracteres.`);
      hasError = true;
    }

    if (hasError || parsedQty === null) return;

    lend.mutate(
      {
        body: {
          athleteId: chosenAthleteId,
          variantId,
          quantity: parsedQty,
          ...(trimmedLentOn !== '' && { lentOn: trimmedLentOn }),
          ...(trimmedNote !== '' && { note: trimmedNote }),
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
            setGeneralError('Não foi possível registrar o empréstimo. Tente novamente.');
            return;
          }
          const msg = inventoryUiError(apiErr.code);
          if (apiErr.code === 'insufficient_stock') {
            setQuantityError(msg);
          } else if (apiErr.code === 'athlete_inactive') {
            if (fixedAthlete) setGeneralError(msg);
            else setAthleteError(msg);
          } else if (apiErr.code === 'variant_inactive' || apiErr.code === 'not_loanable') {
            setVariantError(msg);
          } else {
            setGeneralError(msg);
          }
        },
      },
    );
  }

  return (
    <Dialog title="Emprestar uniforme" onClose={onClose}>
      <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
        {fixedAthlete && (
          <p className="text-sm text-muted-foreground">{`Atleta: ${fixedAthlete.fullName}`}</p>
        )}

        {generalError && <FormError>{generalError}</FormError>}

        {!fixedAthlete && (
          <div className="flex flex-col gap-2">
            <div className="flex flex-col gap-1">
              <Label htmlFor="loan-athlete-search">Buscar atleta por nome</Label>
              <Input
                id="loan-athlete-search"
                type="search"
                autoComplete="off"
                maxLength={120}
                placeholder="Digite o nome do atleta"
                value={athleteSearch}
                onChange={(e) => setAthleteSearch(e.target.value)}
                onClear={() => setAthleteSearch('')}
              />
            </div>

            {athletesQuery.isError ? (
              <RetryNote
                message="Não foi possível carregar os atletas."
                onRetry={() => void athletesQuery.refetch()}
              />
            ) : (
              <div className="flex flex-col gap-1">
                <Label htmlFor="loan-athlete">Atleta</Label>
                <Select
                  id="loan-athlete"
                  value={selectedAthlete?.id ?? ''}
                  aria-invalid={athleteError ? 'true' : undefined}
                  aria-describedby={athleteError ? 'loan-athlete-error' : undefined}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    const found = athleteOptions.find((a) => a.id === nextId);
                    setSelectedAthlete(found ? { id: found.id, fullName: found.fullName } : null);
                    if (athleteError) setAthleteError(null);
                  }}
                >
                  <option value="">Selecione um atleta</option>
                  {athleteOptions.map((athlete) => (
                    <option key={athlete.id} value={athlete.id}>
                      {athlete.fullName}
                    </option>
                  ))}
                </Select>
                {athleteError && (
                  <p
                    id="loan-athlete-error"
                    role="alert"
                    className="text-sm font-medium text-danger"
                  >
                    {athleteError}
                  </p>
                )}
              </div>
            )}
          </div>
        )}

        {fixedItem === undefined && itemsQuery.isError ? (
          <RetryNote message={INVENTORY_LOAD_ERROR} onRetry={() => void itemsQuery.refetch()} />
        ) : (
          <div className="flex flex-col gap-1">
            <Label htmlFor="loan-variant">Item / tamanho</Label>
            <Select
              id="loan-variant"
              value={variantId}
              aria-invalid={variantError ? 'true' : undefined}
              aria-describedby={variantError ? 'loan-variant-error' : undefined}
              onChange={(e) => {
                setVariantId(e.target.value);
                if (variantError) setVariantError(null);
              }}
            >
              <option value="">Selecione um item e tamanho</option>
              {variantOptions.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.label}
                </option>
              ))}
            </Select>
            {variantError && (
              <p id="loan-variant-error" role="alert" className="text-sm font-medium text-danger">
                {variantError}
              </p>
            )}
          </div>
        )}

        <div className="flex flex-col gap-1">
          <Label htmlFor="loan-quantity">Quantidade</Label>
          <Input
            id="loan-quantity"
            type="number"
            inputMode="numeric"
            min={LOAN_MIN_QUANTITY}
            max={LOAN_MAX_QUANTITY}
            aria-invalid={quantityError ? 'true' : undefined}
            aria-describedby={quantityError ? 'loan-quantity-error' : undefined}
            value={quantityRaw}
            onChange={(e) => {
              setQuantityRaw(e.target.value);
              if (quantityError) setQuantityError(null);
            }}
          />
          {quantityError && (
            <p id="loan-quantity-error" role="alert" className="text-sm font-medium text-danger">
              {quantityError}
            </p>
          )}
        </div>

        <div className="flex flex-col gap-1">
          <Label htmlFor="loan-lent-on">Data da entrega (opcional)</Label>
          <DateField
            id="loan-lent-on"
            max={todayInBrazil()}
            aria-invalid={lentOnError ? 'true' : undefined}
            aria-describedby={lentOnError ? 'loan-lent-on-error' : undefined}
            value={lentOn}
            onChange={(e) => {
              setLentOn(e.target.value);
              if (lentOnError) setLentOnError(null);
            }}
          />
          {lentOnError && (
            <p id="loan-lent-on-error" role="alert" className="text-sm font-medium text-danger">
              {lentOnError}
            </p>
          )}
        </div>

        <div className="flex flex-col gap-1">
          <Label htmlFor="loan-note">Observação (opcional)</Label>
          <Input
            id="loan-note"
            autoComplete="off"
            maxLength={LOAN_NOTE_MAX_LENGTH}
            placeholder="Opcional"
            aria-invalid={noteError ? 'true' : undefined}
            aria-describedby={noteError ? 'loan-note-error' : undefined}
            value={note}
            onChange={(e) => {
              setNote(e.target.value);
              if (noteError) setNoteError(null);
            }}
          />
          {noteError && (
            <p id="loan-note-error" role="alert" className="text-sm font-medium text-danger">
              {noteError}
            </p>
          )}
        </div>

        <DialogActions
          submitLabel="Emprestar"
          pendingLabel="Registrando…"
          pending={lend.isPending}
          onCancel={onClose}
        />
      </form>
    </Dialog>
  );
}

/**
 * Dialog to return units of an open loan (`POST /api/loans/:id/return`, M8-D18).
 * Defaults to `loan.outstandingQuantity` and blocks returning more than what is still out.
 */
export function ReturnLoanDialog({
  loan,
  onClose,
}: {
  loan: LoanActionTarget;
  onClose: () => void;
}) {
  const invalidate = useInvalidateInventory();
  const [quantityRaw, setQuantityRaw] = useState(String(loan.outstandingQuantity));
  const [quantityError, setQuantityError] = useState<string | null>(null);
  const [generalError, setGeneralError] = useState<string | null>(null);

  const returnLoan = useMutation(postApiLoansByIdReturnMutation());

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setQuantityError(null);
    setGeneralError(null);
    returnLoan.reset();

    const parsedQty = parsePositiveInt(quantityRaw);
    if (parsedQty === null) {
      setQuantityError('Informe uma quantidade válida.');
      return;
    }
    if (parsedQty < LOAN_MIN_QUANTITY) {
      setQuantityError(`A quantidade deve ser pelo menos ${LOAN_MIN_QUANTITY}.`);
      return;
    }
    if (parsedQty > loan.outstandingQuantity) {
      setQuantityError(inventoryErrorLabel('loan_over_return'));
      return;
    }

    returnLoan.mutate(
      {
        path: { id: loan.id },
        body: { quantity: parsedQty },
      },
      {
        onSuccess: () => {
          void invalidate();
          onClose();
        },
        onError: (error) => {
          const apiErr = readApiError(error);
          if (!apiErr) {
            setGeneralError('Não foi possível registrar a devolução. Tente novamente.');
            return;
          }
          const msg = inventoryUiError(apiErr.code);
          if (apiErr.code === 'loan_over_return') {
            setQuantityError(msg);
          } else {
            setGeneralError(msg);
          }
        },
      },
    );
  }

  return (
    <Dialog title="Devolver uniforme" onClose={onClose}>
      <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
        <p className="text-sm text-muted-foreground">
          {[
            loan.athleteName,
            `${loan.itemName} · ${loan.variantLabel}`,
            `Em aberto: ${loan.outstandingQuantity} de ${loan.quantity}`,
          ]
            .filter(Boolean)
            .join(' · ')}
        </p>

        {generalError && <FormError>{generalError}</FormError>}

        <div className="flex flex-col gap-1">
          <Label htmlFor="return-quantity">Quantidade a devolver</Label>
          <Input
            id="return-quantity"
            type="number"
            inputMode="numeric"
            min={LOAN_MIN_QUANTITY}
            max={loan.outstandingQuantity}
            aria-invalid={quantityError ? 'true' : undefined}
            aria-describedby={quantityError ? 'return-quantity-error' : undefined}
            value={quantityRaw}
            onChange={(e) => {
              setQuantityRaw(e.target.value);
              if (quantityError) setQuantityError(null);
            }}
          />
          {quantityError && (
            <p id="return-quantity-error" role="alert" className="text-sm font-medium text-danger">
              {quantityError}
            </p>
          )}
        </div>

        <DialogActions
          submitLabel="Confirmar devolução"
          pendingLabel="Registrando…"
          pending={returnLoan.isPending}
          onCancel={onClose}
        />
      </form>
    </Dialog>
  );
}

/**
 * Dialog to mark units of an open loan as lost (`POST /api/loans/:id/lost`, M8-D18).
 * Requires a non-blank pt-BR note and a quantity within `1..outstandingQuantity`.
 */
export function MarkLostLoanDialog({
  loan,
  onClose,
}: {
  loan: LoanActionTarget;
  onClose: () => void;
}) {
  const invalidate = useInvalidateInventory();
  const [quantityRaw, setQuantityRaw] = useState(String(loan.outstandingQuantity));
  const [note, setNote] = useState('');
  const [quantityError, setQuantityError] = useState<string | null>(null);
  const [noteError, setNoteError] = useState<string | null>(null);
  const [generalError, setGeneralError] = useState<string | null>(null);

  const markLost = useMutation(postApiLoansByIdLostMutation());

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setQuantityError(null);
    setNoteError(null);
    setGeneralError(null);
    markLost.reset();

    let hasError = false;
    const parsedQty = parsePositiveInt(quantityRaw);
    if (parsedQty === null) {
      setQuantityError('Informe uma quantidade válida.');
      hasError = true;
    } else if (parsedQty < LOAN_MIN_QUANTITY) {
      setQuantityError(`A quantidade deve ser pelo menos ${LOAN_MIN_QUANTITY}.`);
      hasError = true;
    } else if (parsedQty > loan.outstandingQuantity) {
      setQuantityError(inventoryErrorLabel('loan_over_return'));
      hasError = true;
    }

    const trimmedNote = note.trim();
    if (trimmedNote === '') {
      setNoteError('Informe uma observação sobre a perda.');
      hasError = true;
    } else if (trimmedNote.length > LOAN_NOTE_MAX_LENGTH) {
      setNoteError(`A observação deve ter no máximo ${LOAN_NOTE_MAX_LENGTH} caracteres.`);
      hasError = true;
    }

    if (hasError || parsedQty === null) return;

    markLost.mutate(
      {
        path: { id: loan.id },
        body: { quantity: parsedQty, note: trimmedNote },
      },
      {
        onSuccess: () => {
          void invalidate();
          onClose();
        },
        onError: (error) => {
          const apiErr = readApiError(error);
          if (!apiErr) {
            setGeneralError('Não foi possível registrar a perda. Tente novamente.');
            return;
          }
          const msg = inventoryUiError(apiErr.code);
          if (apiErr.code === 'loan_over_return') {
            setQuantityError(msg);
          } else {
            setGeneralError(msg);
          }
        },
      },
    );
  }

  return (
    <Dialog title="Registrar perda" onClose={onClose}>
      <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
        <p className="text-sm text-muted-foreground">
          {[
            loan.athleteName,
            `${loan.itemName} · ${loan.variantLabel}`,
            `Em aberto: ${loan.outstandingQuantity} de ${loan.quantity}`,
          ]
            .filter(Boolean)
            .join(' · ')}
        </p>

        {generalError && <FormError>{generalError}</FormError>}

        <div className="flex flex-col gap-1">
          <Label htmlFor="lost-quantity">Quantidade perdida</Label>
          <Input
            id="lost-quantity"
            type="number"
            inputMode="numeric"
            min={LOAN_MIN_QUANTITY}
            max={loan.outstandingQuantity}
            aria-invalid={quantityError ? 'true' : undefined}
            aria-describedby={quantityError ? 'lost-quantity-error' : undefined}
            value={quantityRaw}
            onChange={(e) => {
              setQuantityRaw(e.target.value);
              if (quantityError) setQuantityError(null);
            }}
          />
          {quantityError && (
            <p id="lost-quantity-error" role="alert" className="text-sm font-medium text-danger">
              {quantityError}
            </p>
          )}
        </div>

        <div className="flex flex-col gap-1">
          <Label htmlFor="lost-note">Observação</Label>
          <Input
            id="lost-note"
            autoComplete="off"
            maxLength={LOAN_NOTE_MAX_LENGTH}
            required
            placeholder="Informe o que aconteceu com a peça"
            aria-invalid={noteError ? 'true' : undefined}
            aria-describedby={noteError ? 'lost-note-error' : undefined}
            value={note}
            onChange={(e) => {
              setNote(e.target.value);
              if (noteError) setNoteError(null);
            }}
          />
          {noteError && (
            <p id="lost-note-error" role="alert" className="text-sm font-medium text-danger">
              {noteError}
            </p>
          )}
        </div>

        <DialogActions
          submitLabel="Registrar perda"
          pendingLabel="Registrando…"
          pending={markLost.isPending}
          onCancel={onClose}
        />
      </form>
    </Dialog>
  );
}
