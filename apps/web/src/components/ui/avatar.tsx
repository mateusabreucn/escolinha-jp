import { useState } from 'react';
import { cn } from '@/lib/utils';

/** "Maria Souza" becomes "MS"; one name gives one letter. By character, so an emoji stays whole. */
export function initialsOf(name: string): string {
  const words = name.normalize('NFC').split(/\s+/).filter(Boolean);
  const letters = [words[0], words.length > 1 ? words.at(-1) : undefined];
  return letters
    .map((word) => [...(word ?? '')][0] ?? '')
    .join('')
    .toLocaleUpperCase('pt-BR');
}

export interface AvatarProps {
  /** The address of the picture; `null` when there is none. */
  src: string | null;
  /** Whose it is: the initials come from it. */
  name: string;
  /** What the picture says to a screen reader; empty where the name is written beside it. */
  alt: string;
  /** The size and the text size of the initials (`size-8 text-sm`). */
  className: string;
  loading?: 'lazy';
}

/**
 * A round picture of a person, or the initials when there is none or it does not load. It knows
 * nothing about where the picture comes from: the caller gives the address.
 */
export function Avatar({ src, name, alt, className, loading }: AvatarProps) {
  // The address that failed, not a flag: another picture gets its own try.
  const [failed, setFailed] = useState<string | null>(null);
  return (
    <span
      data-slot="avatar"
      className={cn(
        'flex shrink-0 items-center justify-center overflow-hidden rounded-full border border-border bg-muted font-semibold text-muted-foreground',
        className,
      )}
    >
      {src === null || src === failed ? (
        <span aria-hidden="true">{initialsOf(name)}</span>
      ) : (
        <img
          src={src}
          alt={alt}
          loading={loading}
          className="size-full object-cover"
          onError={() => setFailed(src)}
        />
      )}
    </span>
  );
}
