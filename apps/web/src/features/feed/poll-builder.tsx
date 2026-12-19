import {
  POLL_MAX_OPTIONS,
  POLL_MIN_OPTIONS,
  POLL_OPTION_LABEL_MAX_LENGTH,
} from '@escolinha/shared';
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import { useId } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { cn } from '@/lib/utils';
import {
  POLL_ADD_OPTION_LABEL,
  POLL_CLEAR_CLOSE_LABEL,
  POLL_CLOSES_AT_LABEL,
  POLL_CLOSES_DATE_LABEL,
  POLL_CLOSES_TIME_LABEL,
  POLL_MAX_OPTIONS_HINT,
  POLL_MULTIPLE_LABEL,
  POLL_OPTIONS_LOCKED_NOTICE,
} from './labels';
import type { PollOptionDraft } from './post-form-values';

export interface PollBuilderProps {
  options: readonly PollOptionDraft[];
  multiple: boolean;
  closesDate: string;
  closesTime: string;
  locked: boolean;
  disabled?: boolean | undefined;
  optionsError?: string | undefined;
  closesAtError?: string | undefined;
  onChangeOption: (localId: string, label: string) => void;
  onAddOption: () => void;
  onRemoveOption: (localId: string) => void;
  onMoveOption: (index: number, direction: -1 | 1) => void;
  onChangeMultiple: (checked: boolean) => void;
  onChangeClosesDate: (date: string) => void;
  onChangeClosesTime: (time: string) => void;
  onClearClosesAt: () => void;
}

/**
 * Poll editor section for the Mural composer (M8-D11, M8-20).
 * Supports 2–10 options with add/remove/reorder, multiple-choice toggle, and optional
 * Rio Verde closing date/time. Once a poll has votes, options and multiple-choice become
 * read-only while closing date/time remains editable.
 */
export function PollBuilder({
  options,
  multiple,
  closesDate,
  closesTime,
  locked,
  disabled,
  optionsError,
  closesAtError,
  onChangeOption,
  onAddOption,
  onRemoveOption,
  onMoveOption,
  onChangeMultiple,
  onChangeClosesDate,
  onChangeClosesTime,
  onClearClosesAt,
}: PollBuilderProps) {
  const id = useId();
  const lockedNoticeId = `${id}-locked-notice`;
  const optionsErrorId = `${id}-options-error`;
  const closesDateId = `${id}-closes-date`;
  const closesTimeId = `${id}-closes-time`;
  const closesErrorId = `${id}-closes-error`;
  const maxHintId = `${id}-max-hint`;

  const atMin = options.length <= POLL_MIN_OPTIONS;
  const atMax = options.length >= POLL_MAX_OPTIONS;
  const optionControlsDisabled = Boolean(disabled) || locked;
  const hasClosingValue = closesDate.trim().length > 0 || closesTime.trim().length > 0;

  return (
    <div className="flex min-w-0 flex-col gap-4">
      {locked && (
        <p
          id={lockedNoticeId}
          className="rounded-md border border-border bg-muted p-3 text-sm text-foreground"
        >
          {POLL_OPTIONS_LOCKED_NOTICE}
        </p>
      )}

      <div className="flex min-w-0 flex-col gap-3">
        <p className="text-sm text-muted-foreground">
          {options.length} de {POLL_MAX_OPTIONS} opções
        </p>

        <ol className="flex min-w-0 flex-col gap-3">
          {options.map((option, index) => {
            const inputId = `${id}-option-${option.localId}`;
            const num = index + 1;
            return (
              <li key={option.localId} className="flex min-w-0 flex-col gap-2">
                <Label htmlFor={inputId}>Opção {num}</Label>
                <div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:items-center">
                  <Input
                    id={inputId}
                    value={option.label}
                    maxLength={POLL_OPTION_LABEL_MAX_LENGTH}
                    disabled={optionControlsDisabled}
                    aria-invalid={optionsError && !locked ? true : undefined}
                    aria-describedby={
                      locked ? lockedNoticeId : optionsError ? optionsErrorId : undefined
                    }
                    placeholder={`Texto da opção ${num}`}
                    onChange={(event) => onChangeOption(option.localId, event.currentTarget.value)}
                    className="min-w-0 flex-1"
                  />
                  {!locked && (
                    <div className="flex shrink-0 items-center gap-1">
                      <Button
                        type="button"
                        variant="secondary"
                        disabled={Boolean(disabled) || index === 0}
                        aria-label={`Mover opção ${num} para cima`}
                        onClick={() => onMoveOption(index, -1)}
                        className="min-h-11 min-w-11 px-2"
                      >
                        <ArrowUp className="size-4" aria-hidden="true" />
                      </Button>
                      <Button
                        type="button"
                        variant="secondary"
                        disabled={Boolean(disabled) || index === options.length - 1}
                        aria-label={`Mover opção ${num} para baixo`}
                        onClick={() => onMoveOption(index, 1)}
                        className="min-h-11 min-w-11 px-2"
                      >
                        <ArrowDown className="size-4" aria-hidden="true" />
                      </Button>
                      <Button
                        type="button"
                        variant="secondary"
                        disabled={Boolean(disabled) || atMin}
                        aria-label={`Remover opção ${num}`}
                        onClick={() => onRemoveOption(option.localId)}
                        className="min-h-11 min-w-11 px-2"
                      >
                        <Trash2 className="size-4" aria-hidden="true" />
                      </Button>
                    </div>
                  )}
                </div>
              </li>
            );
          })}
        </ol>

        {!locked && (
          <div className="flex flex-col gap-1">
            <Button
              type="button"
              variant="secondary"
              disabled={Boolean(disabled) || atMax}
              aria-describedby={atMax ? maxHintId : undefined}
              onClick={onAddOption}
              className="self-start"
            >
              <Plus className="size-4" aria-hidden="true" />
              {POLL_ADD_OPTION_LABEL}
            </Button>
            {atMax && (
              <p id={maxHintId} className="text-sm text-muted-foreground">
                {POLL_MAX_OPTIONS_HINT}
              </p>
            )}
          </div>
        )}

        {optionsError && (
          <p id={optionsErrorId} role="alert" className="text-sm font-medium text-danger">
            {optionsError}
          </p>
        )}
      </div>

      <label className="flex min-h-11 items-center gap-3 text-base">
        <input
          type="checkbox"
          checked={multiple}
          disabled={optionControlsDisabled}
          aria-describedby={locked ? lockedNoticeId : undefined}
          onChange={(event) => onChangeMultiple(event.currentTarget.checked)}
          className="size-5 shrink-0 accent-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        />
        <span className={cn(optionControlsDisabled && 'text-muted-foreground')}>
          {POLL_MULTIPLE_LABEL}
        </span>
      </label>

      <div className="flex min-w-0 flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm font-medium text-foreground">
            {POLL_CLOSES_AT_LABEL}{' '}
            <span className="font-normal text-muted-foreground">(opcional)</span>
          </p>
          {hasClosingValue && (
            <Button
              type="button"
              variant="secondary"
              disabled={disabled}
              onClick={onClearClosesAt}
              className="min-h-11"
            >
              {POLL_CLEAR_CLOSE_LABEL}
            </Button>
          )}
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="flex min-w-0 flex-col gap-1">
            <Label htmlFor={closesDateId}>{POLL_CLOSES_DATE_LABEL}</Label>
            <Input
              id={closesDateId}
              type="date"
              value={closesDate}
              disabled={disabled}
              aria-invalid={closesAtError ? true : undefined}
              aria-describedby={closesAtError ? closesErrorId : undefined}
              onChange={(event) => onChangeClosesDate(event.currentTarget.value)}
            />
          </div>
          <div className="flex min-w-0 flex-col gap-1">
            <Label htmlFor={closesTimeId}>{POLL_CLOSES_TIME_LABEL}</Label>
            <Input
              id={closesTimeId}
              type="time"
              value={closesTime}
              disabled={disabled}
              aria-invalid={closesAtError ? true : undefined}
              aria-describedby={closesAtError ? closesErrorId : undefined}
              onChange={(event) => onChangeClosesTime(event.currentTarget.value)}
            />
          </div>
        </div>

        {closesAtError && (
          <p id={closesErrorId} role="alert" className="text-sm font-medium text-danger">
            {closesAtError}
          </p>
        )}
      </div>
    </div>
  );
}
