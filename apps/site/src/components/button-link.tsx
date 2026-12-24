import { ArrowDown, ArrowUpRight } from 'lucide-react';
import type { ReactNode } from 'react';

const VARIANTS = {
  /** The one main action on a blue band. */
  accent: 'bg-accent text-accent-foreground hover:opacity-90 focus-visible:outline-accent',
  primary: 'bg-primary text-primary-foreground hover:opacity-90 focus-visible:outline-ring',
  outline:
    'border border-border bg-background text-foreground hover:border-primary hover:text-primary focus-visible:outline-ring',
} as const;

const SIZES = {
  md: 'min-h-11 px-5 text-base',
  lg: 'min-h-14 px-8 text-lg',
} as const;

export interface ButtonLinkProps {
  /** An anchor of the page, or an `https` address already checked by `isSafeExternalUrl`. */
  href: string;
  variant: keyof typeof VARIANTS;
  size?: keyof typeof SIZES;
  className?: string;
  children: ReactNode;
}

/** A link that looks like a button. Anything but a page anchor opens in a new tab. */
export function ButtonLink({
  href,
  variant,
  size = 'md',
  className = '',
  children,
}: ButtonLinkProps) {
  const isAnchor = href.startsWith('#');
  const Icon = isAnchor ? ArrowDown : ArrowUpRight;
  return (
    <a
      href={href}
      {...(isAnchor ? {} : { target: '_blank', rel: 'noopener noreferrer' })}
      className={`inline-flex items-center justify-center gap-2 rounded-md font-semibold whitespace-nowrap transition-[transform,opacity,color,border-color] duration-150 ease-out active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 motion-reduce:transition-none ${VARIANTS[variant]} ${SIZES[size]} ${className}`}
    >
      <span>{children}</span>
      <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
    </a>
  );
}
