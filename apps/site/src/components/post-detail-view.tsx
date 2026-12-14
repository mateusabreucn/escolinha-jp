import type { PublicPost } from '@escolinha/api-client';
import { ArrowLeft } from 'lucide-react';
import Image from 'next/image';
import Link from 'next/link';
import { formatFullDate, POST_TYPE_LABELS } from '@/lib/format';
import { MarkdownView } from './markdown-view';

export interface PostDetailViewProps {
  post: PublicPost;
}

export function PostDetailView({ post }: PostDetailViewProps) {
  return (
    <article className="mx-auto max-w-4xl px-4 py-10 sm:px-6 lg:py-16">
      <div className="mb-8">
        <Link
          href="/novidades"
          className="inline-flex min-h-11 items-center gap-2 rounded-md pr-3 text-base font-semibold text-primary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          <ArrowLeft className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>Voltar para novidades</span>
        </Link>
      </div>

      <header className="space-y-4 border-b border-border pb-8">
        <div className="flex flex-wrap items-center gap-3 text-sm font-semibold text-muted-foreground">
          <span className="rounded bg-accent px-2.5 py-0.5 text-accent-foreground">
            {POST_TYPE_LABELS[post.type]}
          </span>
          <time dateTime={post.day}>{formatFullDate(post.day)}</time>
        </div>

        <h1 className="font-display text-3xl font-extrabold leading-tight tracking-tight text-primary sm:text-4xl lg:text-5xl">
          {post.title}
        </h1>
      </header>

      <div className="py-8">
        <MarkdownView tree={post.body} className="max-w-[65ch]" />
      </div>

      {post.images.length > 0 && (
        <section aria-label="Fotos da publicação" className="space-y-6 pb-8">
          <div
            className={
              post.images.length === 1
                ? 'grid grid-cols-1 gap-6'
                : 'grid grid-cols-1 gap-6 sm:grid-cols-2'
            }
          >
            {post.images.map((image, index) => (
              <figure
                key={`${image.url}-${index}`}
                className="overflow-hidden rounded-lg border border-border bg-muted"
              >
                <div className="relative aspect-[16/10] w-full overflow-hidden bg-muted">
                  <Image
                    src={image.url}
                    alt={image.caption ?? post.title}
                    width={960}
                    height={600}
                    sizes={
                      post.images.length === 1
                        ? '(min-width: 1024px) 896px, 100vw'
                        : '(min-width: 640px) 50vw, 100vw'
                    }
                    className="h-full w-full object-cover"
                  />
                </div>
                {image.caption && (
                  <figcaption className="border-t border-border bg-background px-4 py-3 text-sm leading-relaxed text-muted-foreground">
                    {image.caption}
                  </figcaption>
                )}
              </figure>
            ))}
          </div>
        </section>
      )}

      <div className="border-t border-border pt-8">
        <Link
          href="/novidades"
          className="inline-flex min-h-11 items-center gap-2 rounded-md border border-border bg-background px-5 text-base font-semibold text-foreground transition-colors hover:border-primary hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          <ArrowLeft className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>Voltar para novidades</span>
        </Link>
      </div>
    </article>
  );
}
