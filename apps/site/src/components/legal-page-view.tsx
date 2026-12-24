import type { MarkdownDocument } from '@escolinha/shared';
import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';
import { MarkdownView } from './markdown-view';

export interface LegalPageViewProps {
  title: string;
  document: MarkdownDocument;
}

export function LegalPageView({ title, document }: LegalPageViewProps) {
  return (
    <article className="mx-auto max-w-4xl px-4 py-10 sm:px-6 lg:py-16">
      <div className="mb-8">
        <Link
          href="/"
          className="inline-flex min-h-11 items-center gap-2 rounded-md pr-3 text-base font-semibold text-primary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          <ArrowLeft className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>Voltar ao início</span>
        </Link>
      </div>

      <header className="space-y-3 border-b border-border pb-6">
        <h1 className="font-display text-3xl font-extrabold leading-tight tracking-tight text-primary sm:text-4xl lg:text-5xl">
          {title}
        </h1>
      </header>

      <div className="py-8">
        <MarkdownView tree={document} className="max-w-[65ch] text-base" />
      </div>
    </article>
  );
}
