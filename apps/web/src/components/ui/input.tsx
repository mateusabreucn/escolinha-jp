import { X } from 'lucide-react';
import { useRef, useState, type ChangeEvent, type ComponentProps, type Ref } from 'react';
import { cn } from '@/lib/utils';

/**
 * shadcn/ui `input` (CLI 4.24.1), restyled with the panel tokens: 44 px high below `md`, 36 px from
 * `md`, an 8 px radius, a hairline border and the one focus ring. The text is centred by the
 * height, never by vertical padding. 16 px text on phones (no zoom on focus), 14 px from `md`.
 *
 * With `onClear`, a small "Limpar" button sits inside the field while it has text and is enabled.
 * It is a 44 px target on touch and a 24 px one from `md`, and it returns the focus to the field.
 */
export interface InputProps extends ComponentProps<'input'> {
  /** Shows the clear button. The caller empties its own state; an uncontrolled field is emptied here. */
  onClear?: () => void;
}

function setRef<T>(ref: Ref<T> | undefined, node: T | null) {
  if (typeof ref === 'function') ref(node);
  else if (ref) ref.current = node;
}

const inputClasses = [
  'min-h-11 w-full rounded-md border border-border bg-background px-3 text-base text-foreground',
  'md:min-h-control md:text-sm',
  'placeholder:text-muted-foreground',
  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
  'disabled:cursor-not-allowed disabled:opacity-50',
];

export function Input({
  className,
  onClear,
  ref,
  value,
  defaultValue,
  disabled,
  onChange,
  ...props
}: InputProps) {
  const field = useRef<HTMLInputElement | null>(null);
  const isControlled = value !== undefined;
  const [typed, setTyped] = useState(() => String(defaultValue ?? '').length > 0);

  const attach = (node: HTMLInputElement | null) => {
    field.current = node;
    setRef(ref, node);
  };

  const control = (
    <input
      data-slot="input"
      ref={attach}
      value={value}
      defaultValue={defaultValue}
      disabled={disabled}
      onChange={(event: ChangeEvent<HTMLInputElement>) => {
        if (!isControlled) setTyped(event.target.value.length > 0);
        onChange?.(event);
      }}
      className={cn(inputClasses, onClear && 'pr-11 md:pr-8', className)}
      {...props}
    />
  );

  if (!onClear) return control;

  const hasText = isControlled ? String(value).length > 0 : typed;

  const clear = () => {
    onClear();
    if (!isControlled && field.current) {
      field.current.value = '';
      setTyped(false);
    }
    field.current?.focus();
  };

  return (
    <div className="relative w-full">
      {control}
      {hasText && !disabled && (
        <button
          type="button"
          aria-label="Limpar"
          onClick={clear}
          className={cn(
            'absolute top-1/2 right-0 flex size-11 -translate-y-1/2 cursor-pointer items-center justify-center rounded-md md:right-1.5 md:size-6',
            'text-muted-foreground hover:bg-muted',
            'focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-ring',
          )}
        >
          <X aria-hidden="true" className="size-4 md:size-3.5" />
        </button>
      )}
    </div>
  );
}
