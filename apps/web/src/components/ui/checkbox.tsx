import * as CheckboxPrimitive from '@radix-ui/react-checkbox';
import { Check, Minus } from 'lucide-react';
import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils';

/**
 * shadcn/ui `checkbox` (CLI 4.24.1) on Radix, restyled with the panel tokens: a 20 px box on touch
 * and 16 px from `md`, a 4 px radius, a quiet outline, and Azul JP with a white mark when on. Wrap
 * it in a `<label>` (or tie one with `htmlFor`) so the text toggles it. The Radix tri-state is
 * reduced to what the panel uses: `checked` is a boolean and `indeterminate` is its own flag.
 */
export interface CheckboxProps extends Omit<
  ComponentProps<typeof CheckboxPrimitive.Root>,
  'checked' | 'onCheckedChange'
> {
  checked?: boolean;
  /** Shows a dash instead of the check. Clicking it turns the box on. */
  indeterminate?: boolean;
  onCheckedChange?: (checked: boolean) => void;
}

export function Checkbox({
  className,
  checked,
  indeterminate = false,
  onCheckedChange,
  ...props
}: CheckboxProps) {
  return (
    <CheckboxPrimitive.Root
      data-slot="checkbox"
      checked={indeterminate ? 'indeterminate' : checked}
      onCheckedChange={(state) => onCheckedChange?.(state === true)}
      className={cn(
        'peer inline-flex size-5 shrink-0 cursor-pointer items-center justify-center rounded-sm border border-muted-foreground bg-background transition-colors md:size-4',
        'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
        'disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-danger',
        'data-[state=checked]:border-primary data-[state=checked]:bg-primary data-[state=checked]:text-primary-foreground',
        'data-[state=indeterminate]:border-primary data-[state=indeterminate]:bg-primary data-[state=indeterminate]:text-primary-foreground',
        className,
      )}
      {...props}
    >
      <CheckboxPrimitive.Indicator data-slot="checkbox-indicator" className="flex">
        {indeterminate ? (
          <Minus aria-hidden="true" className="size-4 stroke-3 md:size-3" />
        ) : (
          <Check aria-hidden="true" className="size-4 stroke-3 md:size-3" />
        )}
      </CheckboxPrimitive.Indicator>
    </CheckboxPrimitive.Root>
  );
}
