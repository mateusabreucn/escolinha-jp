/**
 * Finds Tailwind classes that set yellow text (`text-accent`), with any variant prefix
 * (`hover:`, `md:`, `group-hover:`). `text-accent-foreground` (indigo on yellow) is allowed.
 * Yellow on white is 1.18:1, so the accent colour is only ever a background.
 */
export function findYellowTextClasses(source: string): string[] {
  return [...source.matchAll(/(?<![\w-])((?:[\w-]+:)*text-accent)(?![\w-])/g)].map(
    (match) => match[1] ?? '',
  );
}
