import type { PublicPost } from '@escolinha/api-client';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import Link from 'next/link';
import { postExcerpt } from '@/lib/seo';
import { PostCard } from './post-card';

export interface NewsListViewProps {
  items: readonly PublicPost[];
  nextCursor: string | null;
  hasPreviousPage: boolean;
  invalidCursor?: boolean;
}

export function NewsListView({
  items,
  nextCursor,
  hasPreviousPage,
  invalidCursor = false,
}: NewsListViewProps) {
  return (
    <>
      <section className="bg-surface-inverse py-12 text-surface-inverse-foreground lg:py-16">
        <div className="mx-auto max-w-6xl space-y-4 px-4 sm:px-6">
          <h1 className="font-display text-5xl leading-none font-black tracking-tight text-surface-inverse-foreground italic lg:text-7xl">
            Novidades
          </h1>
          <p className="max-w-[58ch] text-base leading-relaxed text-surface-inverse-foreground/90 sm:text-lg">
            Notícias, avisos e conquistas da Escolinha JP em Rio Verde.
          </p>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-4 py-12 sm:px-6 lg:py-16">
        {invalidCursor ? (
          <div className="space-y-4 rounded-lg border border-border bg-muted p-6 sm:p-8">
            <p className="text-base leading-relaxed text-foreground">
              Não foi possível abrir esta página da lista de novidades.
            </p>
            <Link
              href="/novidades"
              className="inline-flex min-h-11 items-center gap-2 rounded-md bg-primary px-5 text-base font-semibold text-primary-foreground transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              <span>Ver novidades mais recentes</span>
            </Link>
          </div>
        ) : items.length === 0 ? (
          <div className="space-y-4 rounded-lg border border-border bg-muted p-6 sm:p-8">
            <p className="text-base leading-relaxed text-foreground">
              Nenhuma novidade publicada no momento.
            </p>
            <Link
              href="/"
              className="inline-flex min-h-11 items-center gap-2 rounded-md bg-primary px-5 text-base font-semibold text-primary-foreground transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              <ArrowLeft className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Voltar ao início</span>
            </Link>
          </div>
        ) : (
          <div className="space-y-10">
            <div className="grid gap-x-6 gap-y-10 md:grid-cols-2 lg:grid-cols-3">
              {items.map((post) => {
                const summary = postExcerpt(post, 140);
                return (
                  <PostCard
                    key={post.id}
                    post={post}
                    heading="h2"
                    summary={summary === post.title ? undefined : summary}
                  />
                );
              })}
            </div>

            {(nextCursor || hasPreviousPage) && (
              <nav
                aria-label="Paginação de novidades"
                className="flex flex-wrap items-center justify-between gap-4 border-t border-border pt-8"
              >
                {hasPreviousPage ? (
                  <Link
                    href="/novidades"
                    className="inline-flex min-h-11 items-center gap-2 rounded-md border border-border bg-background px-5 text-base font-semibold text-foreground transition-colors hover:border-primary hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                  >
                    <ArrowLeft className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>Mais recentes</span>
                  </Link>
                ) : (
                  <span />
                )}

                {nextCursor && (
                  <Link
                    href={`/novidades?cursor=${encodeURIComponent(nextCursor)}`}
                    className="inline-flex min-h-11 items-center gap-2 rounded-md bg-primary px-6 text-base font-semibold text-primary-foreground transition-[transform,opacity] hover:opacity-90 active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring motion-reduce:transition-none"
                  >
                    <span>Carregar mais</span>
                    <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
                  </Link>
                )}
              </nav>
            )}
          </div>
        )}
      </section>
    </>
  );
}
