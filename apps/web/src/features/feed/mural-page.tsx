import {
  getApiPostsInfiniteOptions,
  getApiPostsUnreadCountQueryKey,
  postApiPostsSeenMutation,
} from '@escolinha/api-client';
import { POST_TYPES, postTypeLabels, type PostType } from '@escolinha/shared';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Megaphone, Plus } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router';
import { Button } from '@/components/ui/button';
import { ListEmptyState } from '@/components/ui/empty-state';
import { Page } from '@/components/ui/page';
import { useCurrentActor } from '@/features/auth/use-current-actor';
import { LoadingNote, RetryNote } from '@/features/groups/ui-parts';
import { cn } from '@/lib/utils';
import { canCreatePost } from './access';
import { groupPosts, isPostNew } from './feed-periods';
import { HighlightsCard } from './highlights-card';
import {
  ALL_TYPES_LABEL,
  EMPTY_STATE,
  END_OF_LIST,
  LIST_ERROR,
  LOAD_MORE_LABEL,
  LOADING_MORE_LABEL,
  MURAL_TITLE,
  NEW_POST_LABEL,
  periodLabels,
  PINNED_HEADING,
} from './labels';
import { PostCard } from './post-card';

function TypeFilter({
  selected,
  onSelect,
}: {
  selected: PostType | undefined;
  onSelect: (type: PostType | undefined) => void;
}) {
  const chipClass = (active: boolean) =>
    cn(
      'inline-flex min-h-11 items-center rounded-md md:min-h-control border px-3 text-sm font-medium transition-colors',
      'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
      active
        ? 'border-primary bg-primary text-primary-foreground'
        : 'border-border bg-background text-foreground hover:bg-muted',
    );

  return (
    <div role="group" aria-label="Filtrar por tipo" className="flex flex-wrap gap-2">
      <button
        type="button"
        aria-pressed={selected === undefined}
        className={chipClass(selected === undefined)}
        onClick={() => onSelect(undefined)}
      >
        {ALL_TYPES_LABEL}
      </button>
      {POST_TYPES.map((type) => (
        <button
          key={type}
          type="button"
          aria-pressed={selected === type}
          className={chipClass(selected === type)}
          onClick={() => onSelect(type)}
        >
          {postTypeLabels[type]}
        </button>
      ))}
    </div>
  );
}

/** Two posts side by side when both keep a readable width. */
const postGrid = 'grid gap-3 xl:grid-cols-2 2xl:grid-cols-3';

export function MuralPage() {
  const { actor, user } = useCurrentActor();
  const queryClient = useQueryClient();
  const [params, setParams] = useSearchParams();
  const selectedType = POST_TYPES.find((value) => value === params.get('tipo'));

  // Capture `seenAt` from the first successful response of this visit so "Novo" marks stay
  // visible during the visit even after `POST /api/posts/seen` runs (M8-D12).
  const [visitSeenAt, setVisitSeenAt] = useState<string | null | undefined>(undefined);
  const markedSeenRef = useRef(false);

  const feed = useInfiniteQuery({
    ...getApiPostsInfiniteOptions({
      query: selectedType ? { type: selectedType } : undefined,
    }),
    initialPageParam: {},
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
    refetchOnMount: 'always',
    retry: false,
  });

  const markSeen = useMutation({
    ...postApiPostsSeenMutation(),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: getApiPostsUnreadCountQueryKey() });
    },
  });

  const firstPage = feed.data?.pages[0];

  useEffect(() => {
    if (!feed.isFetchedAfterMount || !firstPage) return;
    if (visitSeenAt === undefined) {
      setVisitSeenAt(firstPage.seenAt);
    }
    if (!markedSeenRef.current) {
      markedSeenRef.current = true;
      markSeen.mutate({});
    }
  }, [feed.isFetchedAfterMount, firstPage, markSeen, visitSeenAt]);

  function handleSelectType(nextType: PostType | undefined) {
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        if (nextType) next.set('tipo', nextType);
        else next.delete('tipo');
        return next;
      },
      { replace: true },
    );
  }

  // Wait for a fresh mount fetch before showing "Novo" so stale cached `seenAt` from a previous
  // visit never re-marks posts as new on a second visit (M8-D12).
  const canMarkNew = visitSeenAt !== undefined || feed.isFetchedAfterMount;
  const effectiveSeenAt = visitSeenAt !== undefined ? visitSeenAt : (firstPage?.seenAt ?? null);
  const currentUserId = user?.id ?? null;

  let body: ReactNode;
  if (feed.isError && !feed.data) {
    body = <RetryNote message={LIST_ERROR} onRetry={() => void feed.refetch()} />;
  } else if (feed.isPending || !feed.data) {
    body = <LoadingNote />;
  } else {
    const items = feed.data.pages.flatMap((page) => page.items);
    if (items.length === 0) {
      body = (
        <ListEmptyState
          icon={Megaphone}
          title={EMPTY_STATE}
          hasActiveFilters={selectedType !== undefined}
          onClearFilters={() => handleSelectType(undefined)}
        />
      );
    } else {
      const { pinned, sections } = groupPosts(items);
      body = (
        <div className="flex flex-col gap-6">
          {pinned.length > 0 && (
            <section aria-labelledby="mural-pinned-heading" className="flex flex-col gap-3">
              <h2 id="mural-pinned-heading" className="text-lg font-semibold text-foreground">
                {PINNED_HEADING}
              </h2>
              <ul aria-label={PINNED_HEADING} className={postGrid}>
                {pinned.map((post) => (
                  <PostCard
                    key={post.id}
                    post={post}
                    isNew={canMarkNew && isPostNew(post, effectiveSeenAt, currentUserId)}
                  />
                ))}
              </ul>
            </section>
          )}

          {sections.map(({ period, items: periodItems }) => {
            const label = periodLabels[period];
            const headingId = `mural-period-${period}`;
            return (
              <section key={period} aria-labelledby={headingId} className="flex flex-col gap-3">
                <h2 id={headingId} className="text-lg font-semibold text-foreground">
                  {label}
                </h2>
                <ul aria-label={label} className={postGrid}>
                  {periodItems.map((post) => (
                    <PostCard
                      key={post.id}
                      post={post}
                      isNew={canMarkNew && isPostNew(post, effectiveSeenAt, currentUserId)}
                    />
                  ))}
                </ul>
              </section>
            );
          })}

          {feed.isFetchNextPageError && (
            <RetryNote message={LIST_ERROR} onRetry={() => void feed.fetchNextPage()} />
          )}

          {feed.hasNextPage ? (
            <Button
              type="button"
              variant="secondary"
              disabled={feed.isFetchingNextPage}
              onClick={() => void feed.fetchNextPage()}
              className="w-full sm:w-auto sm:self-center"
            >
              {feed.isFetchingNextPage ? LOADING_MORE_LABEL : LOAD_MORE_LABEL}
            </Button>
          ) : (
            <p className="py-2 text-center text-sm text-muted-foreground">{END_OF_LIST}</p>
          )}
        </div>
      );
    }
  }

  return (
    <Page
      title={MURAL_TITLE}
      actions={
        canCreatePost(actor) && (
          <Button asChild>
            <Link to="/mural/novo">
              <Plus aria-hidden className="size-4" />
              {NEW_POST_LABEL}
            </Link>
          </Button>
        )
      }
      toolbar={<TypeFilter selected={selectedType} onSelect={handleSelectType} />}
    >
      <HighlightsCard showMuralLink={false} />
      {body}
    </Page>
  );
}
