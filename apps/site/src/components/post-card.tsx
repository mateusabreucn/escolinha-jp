import type { PublicPost } from '@escolinha/api-client';
import Image from 'next/image';
import Link from 'next/link';
import { formatFullDate, POST_TYPE_LABELS } from '@/lib/format';

export interface PostCardProps {
  post: PublicPost;
  /** `h3` under a section title of the home page, `h2` on the news list. */
  heading: 'h2' | 'h3';
  summary?: string;
}

/** One public post: photo, kind and day, title. Same look on the home page and in the news list. */
export function PostCard({ post, heading: Heading, summary }: PostCardProps) {
  const cover = post.images[0];
  return (
    <article>
      {cover && (
        <Image
          src={cover.url}
          alt={cover.caption ?? post.title}
          width={640}
          height={400}
          sizes="(min-width: 1024px) 33vw, (min-width: 768px) 50vw, 100vw"
          className="mb-4 aspect-[16/10] w-full rounded-lg bg-muted object-cover object-[50%_30%]"
        />
      )}
      <div className="flex flex-wrap items-center gap-3 text-sm font-semibold text-muted-foreground">
        <span className="rounded-sm bg-accent px-2 py-0.5 text-accent-foreground">
          {POST_TYPE_LABELS[post.type]}
        </span>
        <time dateTime={post.day}>{formatFullDate(post.day)}</time>
      </div>
      <Heading className="font-display mt-2 text-2xl leading-tight font-bold [overflow-wrap:anywhere] text-foreground">
        <Link
          href={`/novidades/${post.id}`}
          className="inline-block py-1 underline-offset-4 hover:text-primary hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          {post.title}
        </Link>
      </Heading>
      {summary && (
        <p className="mt-1 leading-relaxed [overflow-wrap:anywhere] text-muted-foreground">
          {summary}
        </p>
      )}
    </article>
  );
}
