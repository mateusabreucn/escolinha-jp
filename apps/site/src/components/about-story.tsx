import type { MarkdownDocument } from '@escolinha/shared';
import { Minus, Plus } from 'lucide-react';
import { splitStory } from '@/lib/home';
import { MarkdownView } from './markdown-view';

/**
 * The "Quem somos" text: the opening at once, the rest behind "Ler a história completa". A native
 * `<details>` opens by keyboard and without JavaScript, and its text is always in the HTML.
 */
export function AboutStory({ story }: { story: MarkdownDocument | null }) {
  const { lead, rest } = splitStory(story);
  return (
    <>
      <MarkdownView tree={lead} className="max-w-[60ch] text-lg" />
      {rest && (
        <details className="group mt-2">
          <summary className="inline-flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-md font-semibold text-primary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden">
            <span className="group-open:hidden">Ler a história completa</span>
            <Plus className="h-4 w-4 shrink-0 group-open:hidden" aria-hidden="true" />
            <span className="hidden group-open:inline">Mostrar menos</span>
            <Minus className="hidden h-4 w-4 shrink-0 group-open:block" aria-hidden="true" />
          </summary>
          <MarkdownView tree={rest} className="mt-2 max-w-[65ch] text-base" />
        </details>
      )}
    </>
  );
}
