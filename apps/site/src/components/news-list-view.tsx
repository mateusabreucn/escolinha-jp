import type { PublicPost } from '@escolinha/api-client';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import Image from 'next/image';
import Link from 'next/link';
import { formatFullDate, POST_TYPE_LABELS } from '@/lib/format';
import { postExcerpt } from '@/lib/seo';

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
          <div className="h-1.5 w-14 rounded-full bg-accent" aria-hidden="true" />
          <h1 className="font-display text-4xl font-extrabold italic leading-[1.1] tracking-tight text-surface-inverse-foreground sm:text-5xl">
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
            <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
              {items.map((post) => {
                const cover = post.images[0];
                const summary = postExcerpt(post, 140);
                return (
                  <article
                    key={post.id}
                    className="flex flex-col overflow-hidden rounded-lg border border-border bg-background shadow-[var(--shadow-sm)]"
                  >
                    {cover && (
                      <div className="relative aspect-[16/10] w-full overflow-hidden bg-muted">
                        <Image
                          src={cover.url}
                          alt={cover.caption ?? post.title}
                          width={640}
                          height={400}
                          sizes="(min-width: 1024px) 33vw, (min-width: 768px) 50vw, 100vw"
                          className="h-full w-full object-cover"
                        />
                      </div>
                    )}
                    <div className="flex flex-1 flex-col gap-3 p-5">
                      <div className="flex flex-wrap items-center gap-3 text-xs font-semibold text-muted-foreground">
                        <span className="rounded bg-accent px-2 py-0.5 text-accent-foreground">
                          {POST_TYPE_LABELS[post.type]}
                        </span>
                        <time dateTime={post.day}>{formatFullDate(post.day)}</time>
                      </div>
                      <h2 className="font-display text-2xl font-bold leading-snug text-foreground">
                        <Link
                          href={`/novidades/${post.id}`}
                          className="hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                        >
                          {post.title}
                        </Link>
                      </h2>
                      {summary !== post.title && (
                        <p className="text-sm leading-relaxed text-muted-foreground">{summary}</p>
                      )}
                      <div className="mt-auto pt-2">
                        <Link
                          href={`/novidades/${post.id}`}
                          className="inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-primary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                        >
                          <span>Ler publicação</span>
                          <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
                        </Link>
                      </div>
                    </div>
                  </article>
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
