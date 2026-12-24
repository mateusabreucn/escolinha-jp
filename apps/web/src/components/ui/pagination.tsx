import { cn } from '@/lib/utils';
import { Button } from './button';

interface PaginationProps {
  /** From 1. */
  page: number;
  pages: number;
  onChange: (page: number) => void;
  className?: string;
}

/**
 * "Anterior", the page and "Próxima" under a list read page by page: across the width on a phone, at
 * the right from `md`. Nothing for a single page.
 */
export function Pagination({ page, pages, onChange, className }: PaginationProps) {
  if (pages <= 1) return null;
  // On a phone the padding follows the width of the screen, so a large text still fits on one line.
  const button = 'max-md:px-[min(1rem,3vw)]';
  return (
    <nav
      aria-label="Páginas"
      className={cn('flex items-center justify-between gap-2 md:justify-end md:gap-3', className)}
    >
      <Button
        type="button"
        variant="secondary"
        disabled={page <= 1}
        onClick={() => onChange(page - 1)}
        className={button}
      >
        Anterior
      </Button>
      <p className="text-center text-sm text-muted-foreground">
        Página {page} de {pages}
      </p>
      <Button
        type="button"
        variant="secondary"
        disabled={page >= pages}
        onClick={() => onChange(page + 1)}
        className={button}
      >
        Próxima
      </Button>
    </nav>
  );
}
