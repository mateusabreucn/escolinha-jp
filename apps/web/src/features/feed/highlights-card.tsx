import { getApiPostsHighlightsOptions } from '@escolinha/api-client';
import { excerpt, parseMarkdown, plainText, postTypeLabels } from '@escolinha/shared';
import { useQuery } from '@tanstack/react-query';
import { useId, type ReactNode } from 'react';
import { Link } from 'react-router';
import { Card, CardTitle } from '@/components/ui/card';
import { LoadingNote, RetryNote } from '@/features/groups/ui-parts';
import { cn } from '@/lib/utils';
import {
  HIGHLIGHTS_LOAD_ERROR,
  HIGHLIGHTS_TITLE,
  IMPORTANT_LABEL,
  PINNED_BADGE_LABEL,
  VIEW_ALL_MURAL_LABEL,
} from './labels';

const MAX_HIGHLIGHTS = 3;
const EXCERPT_MAX_CHARS = 160;

function buildExcerpt(body: string | null): string | null {
  if (!body) return null;
  const tree = parseMarkdown(body);
  const full = plainText(tree).trim();
  if (full.length === 0) return null;
  const sliced = plainText(excerpt(tree, EXCERPT_MAX_CHARS)).trim();
  return sliced.length < full.length ? `${sliced}…` : sliced;
}

function HighlightBadge({
  tone = 'neutral',
  children,
}: {
  tone?: 'neutral' | 'accent' | 'primary';
  children: ReactNode;
}) {
  return (
    <span
      className={cn(
        'shrink-0 rounded-full border px-2 py-0.5 text-xs font-medium',
        tone === 'accent' && 'border-accent bg-accent font-semibold text-accent-foreground',
        tone === 'primary' && 'border-primary bg-primary font-semibold text-primary-foreground',
        tone === 'neutral' && 'border-border text-muted-foreground',
      )}
    >
      {children}
    </span>
  );
}

/**
 * "Avisos em destaque" card on Início and at the top of the Mural (M8-D13): up to 3 pinned or
 * important posts from the last 30 days. Hidden completely when there are no highlights.
 */
export function HighlightsCard({ showMuralLink = true }: { showMuralLink?: boolean } = {}) {
  const headingId = useId();
  const query = useQuery({ ...getApiPostsHighlightsOptions() });

  if (query.isPending) {
    return (
      <Card>
        <section aria-labelledby={headingId} className="flex flex-col gap-2">
          <CardTitle id={headingId}>{HIGHLIGHTS_TITLE}</CardTitle>
          <LoadingNote />
        </section>
      </Card>
    );
  }

  if (query.isError) {
    return (
      <Card>
        <section aria-labelledby={headingId} className="flex flex-col gap-2">
          <CardTitle id={headingId}>{HIGHLIGHTS_TITLE}</CardTitle>
          <RetryNote message={HIGHLIGHTS_LOAD_ERROR} onRetry={() => void query.refetch()} />
        </section>
      </Card>
    );
  }

  const items = query.data.items.slice(0, MAX_HIGHLIGHTS);
  if (items.length === 0) return null;

  return (
    <Card>
      <section aria-labelledby={headingId} className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle id={headingId}>{HIGHLIGHTS_TITLE}</CardTitle>
          {showMuralLink && (
            <Link
              to="/mural"
              className="flex min-h-11 items-center text-sm font-medium text-primary underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              {VIEW_ALL_MURAL_LABEL}
            </Link>
          )}
        </div>

        <ul className="flex flex-col gap-2">
          {items.map((post) => {
            const preview = buildExcerpt(post.body);
            return (
              <li key={post.id} className="min-w-0">
                <Link
                  to={`/mural/${post.id}`}
                  className="flex min-h-11 flex-col gap-1.5 rounded-lg border border-border p-3 text-sm hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                >
                  <span className="flex flex-wrap items-center gap-1.5">
                    {post.pinnedAt !== null && (
                      <HighlightBadge tone="primary">{PINNED_BADGE_LABEL}</HighlightBadge>
                    )}
                    {post.important && (
                      <HighlightBadge tone="accent">{IMPORTANT_LABEL}</HighlightBadge>
                    )}
                    <HighlightBadge>{postTypeLabels[post.type]}</HighlightBadge>
                  </span>
                  <span className="min-w-0 text-base font-semibold text-primary [overflow-wrap:anywhere]">
                    {post.title}
                  </span>
                  {preview && (
                    <span className="line-clamp-2 text-sm text-muted-foreground [overflow-wrap:anywhere]">
                      {preview}
                    </span>
                  )}
                </Link>
              </li>
            );
          })}
        </ul>
      </section>
    </Card>
  );
}
