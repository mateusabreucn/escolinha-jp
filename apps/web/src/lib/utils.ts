import { clsx, type ClassValue } from 'clsx';
import { extendTailwindMerge } from 'tailwind-merge';

// The control heights of `panel.css`: without their names, `md:min-h-control` and `md:min-h-11`
// would both stay, and the order of the CSS would choose.
const twMerge = extendTailwindMerge({
  extend: { theme: { spacing: ['control', 'control-sm'] } },
});

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}
