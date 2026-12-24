import type { PostListItem } from '@escolinha/api-client';
import { excerpt, parseMarkdown, plainText, postTypeLabels } from '@escolinha/shared';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { Card } from '@/components/ui/card';
import { formatDateTime } from '@/lib/format-date-time';
import { cn } from '@/lib/utils';
import {
  commentsLabel,
  DEFAULT_IMAGE_ALT,
  EDITED_LABEL,
  IMPORTANT_LABEL,
  likesLabel,
  NEW_BADGE_LABEL,
  OPEN_POLL_LABEL,
  postImageUrl,
} from './labels';

const EXCERPT_MAX_CHARS = 220;

function buildExcerpt(body: string | null): string | null {
  if (!body) return null;
  const tree = parseMarkdown(body);
  const full = plainText(tree).trim();
  if (full.length === 0) return null;
  const sliced = plainText(excerpt(tree, EXCERPT_MAX_CHARS)).trim();
  return sliced.length < full.length ? `${sliced}…` : sliced;
}

function PostBadge({
  tone = 'neutral',
  children,
}: {
  tone?: 'neutral' | 'accent' | 'primary' | 'muted';
  children: ReactNode;
}) {
  return (
    <span
      className={cn(
        'shrink-0 rounded-full border px-2 py-0.5 text-xs font-medium',
        tone === 'accent' && 'border-accent bg-accent font-semibold text-accent-foreground',
        tone === 'primary' && 'border-primary bg-primary font-semibold text-primary-foreground',
        tone === 'muted' && 'border-border bg-muted text-foreground',
        tone === 'neutral' && 'border-border text-muted-foreground',
      )}
    >
      {children}
    </span>
  );
}

export function PostCard({ post, isNew }: { post: PostListItem; isNew: boolean }) {
  const preview = buildExcerpt(post.body);

  return (
    <li aria-label={post.title} className="min-w-0">
      <Card className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2">
          {post.important && <PostBadge tone="accent">{IMPORTANT_LABEL}</PostBadge>}
          <PostBadge>{postTypeLabels[post.type]}</PostBadge>
          {isNew && <PostBadge tone="primary">{NEW_BADGE_LABEL}</PostBadge>}
          {post.pollOpen === true && <PostBadge tone="muted">{OPEN_POLL_LABEL}</PostBadge>}
        </div>

        <Link
          to={`/mural/${post.id}`}
          className="flex min-h-11 min-w-0 items-center text-base font-semibold text-link hover:underline [overflow-wrap:anywhere] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          {post.title}
        </Link>

        <p className="text-sm text-muted-foreground">
          {post.author.name} · {formatDateTime(post.createdAt)}
          {post.editedAt !== null ? ` · ${EDITED_LABEL}` : ''}
        </p>

        {preview && (
          <p className="whitespace-pre-line text-sm text-foreground [overflow-wrap:anywhere]">
            {preview}
          </p>
        )}

        {post.firstImage && (
          <img
            src={postImageUrl(post.id, post.firstImage.fileId)}
            alt={post.firstImage.caption || DEFAULT_IMAGE_ALT}
            loading="lazy"
            className="max-h-56 w-full rounded-md border border-border object-cover"
          />
        )}

        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground">
          <span>{likesLabel(post.likeCount)}</span>
          <span aria-hidden="true">·</span>
          <span>{commentsLabel(post.commentCount)}</span>
        </p>
      </Card>
    </li>
  );
}
