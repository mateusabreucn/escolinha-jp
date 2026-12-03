import { cn } from '@/lib/utils';

/** `1 comentário novo`, `3 comentários novos`. */
export function newCommentsLabel(count: number): string {
  return count === 1 ? '1 comentário novo' : `${count} comentários novos`;
}

/** `1 novidade`, `3 novidades`. */
export function newsLabel(count: number): string {
  return count === 1 ? '1 novidade' : `${count} novidades`;
}

/**
 * How many things are new, next to a menu entry or a tab; nothing for zero. The number is for the
 * eye and `label` for screen readers. Yellow carries indigo text, with an indigo edge so it stays
 * visible on the yellow of the active menu entry.
 */
export function NewsBadge({
  count,
  label,
  className,
}: {
  count: number;
  label: string;
  className?: string;
}) {
  if (count <= 0) return null;
  // The space keeps the entry's name and the count apart when read aloud; a flex row ignores it.
  return (
    <>
      {' '}
      <span
        className={cn(
          'inline-flex min-w-5 items-center justify-center rounded-full border border-accent-foreground bg-accent px-1 text-xs font-semibold leading-4 text-accent-foreground',
          className,
        )}
      >
        <span aria-hidden="true">{count > 99 ? '99+' : count}</span>
        <span className="sr-only"> {label}</span>
      </span>
    </>
  );
}
