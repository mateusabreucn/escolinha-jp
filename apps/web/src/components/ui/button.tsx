import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import { LoaderCircle } from 'lucide-react';
import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils';

/**
 * shadcn/ui `button` (CLI 4.24.1), restyled with the panel tokens. Text is 16 px on phones and
 * 14 px from `md`; the height is 44 px on phones and 36 px (`sm`: 32 px) from `md`. The colour
 * pairs of every variant are held to WCAG AA in `@escolinha/design-tokens` (`panel-pairs.ts`).
 */
const buttonVariants = cva(
  [
    'relative inline-flex shrink-0 cursor-pointer items-center justify-center gap-2 rounded-md',
    'text-base font-medium transition-colors md:text-sm',
    'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
    'disabled:cursor-not-allowed disabled:opacity-50',
    "[&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  ],
  {
    variants: {
      variant: {
        /** Azul JP. One per screen. */
        primary: 'bg-primary text-primary-foreground hover:bg-primary-hover',
        secondary: 'border border-border bg-background text-foreground hover:bg-muted',
        ghost: 'text-foreground hover:bg-muted',
        danger: 'bg-danger-fill text-primary-foreground hover:bg-danger-fill hover:brightness-90',
        /** Replaces underlined text links that act as buttons: no underline, an icon if wanted. */
        link: 'text-link hover:bg-muted',
      },
      size: {
        default: 'min-h-11 px-4 md:min-h-control',
        /** Row actions. */
        sm: 'min-h-11 px-3 md:min-h-control-sm',
        /**
         * `sm` for a `link` in the flow of a page or a card: its text starts (or ends) on the edge
         * of the column and the hover surface goes past it. A long label wraps inside the column.
         */
        flush: '-mx-3 min-h-11 max-w-[calc(100%+1.5rem)] shrink px-3 text-left md:min-h-control-sm',
      },
    },
    defaultVariants: { variant: 'primary', size: 'default' },
  },
);

export interface ButtonProps extends ComponentProps<'button'>, VariantProps<typeof buttonVariants> {
  asChild?: boolean;
  /** Disables the button and shows a spinner; the label keeps its space, so the width holds. */
  loading?: boolean;
}

export function Button({
  className,
  variant,
  size,
  asChild = false,
  loading = false,
  disabled,
  children,
  ...props
}: ButtonProps) {
  if (asChild) {
    return (
      <Slot
        data-slot="button"
        className={cn(buttonVariants({ variant, size }), className)}
        {...props}
      >
        {children}
      </Slot>
    );
  }
  return (
    <button
      data-slot="button"
      className={cn(buttonVariants({ variant, size }), className)}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...props}
    >
      {loading ? (
        <>
          {/* Transparent, not hidden: the name stays for assistive technology and the width holds. */}
          <span className="inline-flex items-center justify-center gap-2 text-transparent">
            {children}
          </span>
          <LoaderCircle aria-hidden="true" className="absolute size-4 animate-spin" />
        </>
      ) : (
        children
      )}
    </button>
  );
}

export { buttonVariants };
