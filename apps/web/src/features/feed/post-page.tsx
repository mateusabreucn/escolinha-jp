import {
  deleteApiPostsByIdCommentsOpenMutation,
  deleteApiPostsByIdLikeMutation,
  deleteApiPostsByIdMutation,
  deleteApiPostsByIdPinMutation,
  getApiPostsByIdOptions,
  getApiPostsByIdQueryKey,
  getApiPostsHighlightsQueryKey,
  getApiPostsInfiniteQueryKey,
  getApiPostsUnreadCountQueryKey,
  postApiPostsByIdCommentsOpenMutation,
  postApiPostsByIdPinMutation,
  putApiPostsByIdLikeMutation,
  type PostDetail,
  type PostTargetDetail,
} from '@escolinha/api-client';
import { postTargetKindLabels, postTargetRoleLabels, postTypeLabels } from '@escolinha/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Heart } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { readApiError } from '@/features/auth/api-error';
import { FormError, LoadingNote, RetryNote } from '@/features/groups/ui-parts';
import { formatDateTime } from '@/lib/format-date-time';
import { cn } from '@/lib/utils';
import {
  CLOSE_COMMENTS_LABEL,
  DEFAULT_IMAGE_ALT,
  DELETE_POST_LABEL,
  EDITED_LABEL,
  feedErrorMessage,
  IMPORTANT_LABEL,
  LIKE_ERROR,
  likesLabel,
  NO_ACCESS,
  OPEN_COMMENTS_LABEL,
  PIN_ACTION_LABEL,
  PINNED_BADGE_LABEL,
  POST_ACTION_ERROR,
  POST_DELETE_ERROR,
  POST_LOAD_ERROR,
  POST_NOT_FOUND,
  postImageUrl,
  PUBLIC_BADGE_LABEL,
  UNPIN_ACTION_LABEL,
} from './labels';
import { MarkdownView } from './markdown-view';
import { PostCommentsSection } from './post-comments-section';
import { PostPollBlock } from './post-poll-block';

function BackToMural() {
  return (
    <Link
      to="/mural"
      className="flex min-h-11 items-center self-start text-sm font-medium text-primary underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
    >
      Voltar ao mural
    </Link>
  );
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

function formatTargetLabel(target: PostTargetDetail): string {
  switch (target.kind) {
    case 'everyone':
      return postTargetKindLabels.everyone;
    case 'role':
      return postTargetRoleLabels[target.role];
    case 'group':
      return target.name;
    case 'athlete':
      return target.name;
  }
}

export function PostPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [actionError, setActionError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const postQuery = useQuery({
    ...getApiPostsByIdOptions({ path: { id: id ?? '' } }),
    enabled: Boolean(id),
    retry: false,
  });

  function updateCachedPost(updated: PostDetail) {
    if (!id) return;
    queryClient.setQueryData<PostDetail>(getApiPostsByIdQueryKey({ path: { id } }), updated);
    void queryClient.invalidateQueries({ queryKey: getApiPostsInfiniteQueryKey() });
  }

  const likeMutation = useMutation({
    ...putApiPostsByIdLikeMutation(),
    onSuccess: () => {
      setActionError(null);
      if (!id) return;
      void queryClient.invalidateQueries({ queryKey: getApiPostsByIdQueryKey({ path: { id } }) });
      void queryClient.invalidateQueries({ queryKey: getApiPostsInfiniteQueryKey() });
    },
    onError: (error) => {
      setActionError(feedErrorMessage(error, LIKE_ERROR));
    },
  });

  const unlikeMutation = useMutation({
    ...deleteApiPostsByIdLikeMutation(),
    onSuccess: () => {
      setActionError(null);
      if (!id) return;
      void queryClient.invalidateQueries({ queryKey: getApiPostsByIdQueryKey({ path: { id } }) });
      void queryClient.invalidateQueries({ queryKey: getApiPostsInfiniteQueryKey() });
    },
    onError: (error) => {
      setActionError(feedErrorMessage(error, LIKE_ERROR));
    },
  });

  const pinMutation = useMutation({
    ...postApiPostsByIdPinMutation(),
    onSuccess: (updated) => {
      setActionError(null);
      updateCachedPost(updated);
      void queryClient.invalidateQueries({ queryKey: getApiPostsHighlightsQueryKey() });
    },
    onError: (error) => {
      setActionError(feedErrorMessage(error, POST_ACTION_ERROR));
    },
  });

  const unpinMutation = useMutation({
    ...deleteApiPostsByIdPinMutation(),
    onSuccess: (updated) => {
      setActionError(null);
      updateCachedPost(updated);
      void queryClient.invalidateQueries({ queryKey: getApiPostsHighlightsQueryKey() });
    },
    onError: (error) => {
      setActionError(feedErrorMessage(error, POST_ACTION_ERROR));
    },
  });

  const closeCommentsMutation = useMutation({
    ...deleteApiPostsByIdCommentsOpenMutation(),
    onSuccess: (updated) => {
      setActionError(null);
      updateCachedPost(updated);
    },
    onError: (error) => {
      setActionError(feedErrorMessage(error, POST_ACTION_ERROR));
    },
  });

  const openCommentsMutation = useMutation({
    ...postApiPostsByIdCommentsOpenMutation(),
    onSuccess: (updated) => {
      setActionError(null);
      updateCachedPost(updated);
    },
    onError: (error) => {
      setActionError(feedErrorMessage(error, POST_ACTION_ERROR));
    },
  });

  const deletePostMutation = useMutation({
    ...deleteApiPostsByIdMutation(),
    onSuccess: () => {
      setConfirmDelete(false);
      setDeleteError(null);
      void queryClient.invalidateQueries({ queryKey: getApiPostsInfiniteQueryKey() });
      void queryClient.invalidateQueries({ queryKey: getApiPostsHighlightsQueryKey() });
      void queryClient.invalidateQueries({ queryKey: getApiPostsUnreadCountQueryKey() });
      void navigate('/mural', { replace: true });
    },
    onError: (error) => {
      setDeleteError(feedErrorMessage(error, POST_DELETE_ERROR));
    },
  });

  if (!id) {
    return (
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-4">
        <p>{POST_NOT_FOUND}</p>
        <BackToMural />
      </div>
    );
  }

  if (postQuery.isPending) {
    return (
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-4">
        <BackToMural />
        <LoadingNote />
      </div>
    );
  }

  const apiError = postQuery.isError ? readApiError(postQuery.error) : null;
  const isNotFound = apiError?.code === 'post_not_found' || apiError?.code === 'not_found';

  if (postQuery.isError && (!postQuery.data || isNotFound)) {
    if (isNotFound) {
      return (
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-4">
          <p>{POST_NOT_FOUND}</p>
          <BackToMural />
        </div>
      );
    }
    if (apiError?.code === 'forbidden') {
      return (
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-4">
          <p>{NO_ACCESS}</p>
          <BackToMural />
        </div>
      );
    }
    return (
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-4">
        <BackToMural />
        <RetryNote message={POST_LOAD_ERROR} onRetry={() => void postQuery.refetch()} />
      </div>
    );
  }

  const post = postQuery.data;
  if (!post) {
    return (
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-4">
        <BackToMural />
        <LoadingNote />
      </div>
    );
  }
  const sortedImages = [...post.images].sort((a, b) => a.position - b.position);
  const likePending = likeMutation.isPending || unlikeMutation.isPending;
  const pinPending = pinMutation.isPending || unpinMutation.isPending;
  const commentsTogglePending = closeCommentsMutation.isPending || openCommentsMutation.isPending;
  const hasActions = post.canEdit || post.canPin || post.canManageComments || post.canDelete;

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
      <BackToMural />

      <article>
        <Card className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center gap-2">
            {post.important && <PostBadge tone="accent">{IMPORTANT_LABEL}</PostBadge>}
            <PostBadge>{postTypeLabels[post.type]}</PostBadge>
            {post.pinnedAt !== null && <PostBadge tone="muted">{PINNED_BADGE_LABEL}</PostBadge>}
            {post.isPublic && <PostBadge tone="primary">{PUBLIC_BADGE_LABEL}</PostBadge>}
          </div>

          <h1 className="text-2xl font-semibold text-foreground [overflow-wrap:anywhere]">
            {post.title}
          </h1>

          <div className="flex flex-col gap-1 text-sm text-muted-foreground">
            <p>
              {post.author.name} · {formatDateTime(post.createdAt)}
              {post.editedAt !== null ? ` · ${EDITED_LABEL}` : ''}
            </p>
            {post.targets !== null && post.targets.length > 0 && (
              <p className="[overflow-wrap:anywhere]">
                Para: {post.targets.map(formatTargetLabel).join(', ')}
              </p>
            )}
          </div>

          {post.body && <MarkdownView text={post.body} />}

          {sortedImages.length > 0 && (
            <div className="flex flex-col gap-3">
              {sortedImages.map((image) => (
                <figure key={image.fileId} className="flex flex-col gap-1">
                  <img
                    src={postImageUrl(post.id, image.fileId)}
                    alt={image.caption || DEFAULT_IMAGE_ALT}
                    className="max-h-96 w-full rounded-md border border-border object-cover"
                  />
                  {image.caption && (
                    <figcaption className="text-xs text-muted-foreground [overflow-wrap:anywhere]">
                      {image.caption}
                    </figcaption>
                  )}
                </figure>
              ))}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3">
            <Button
              type="button"
              variant={post.liked ? 'primary' : 'secondary'}
              aria-pressed={post.liked}
              aria-label={
                post.liked
                  ? `Descurtir publicação (${likesLabel(post.likeCount)})`
                  : `Curtir publicação (${likesLabel(post.likeCount)})`
              }
              disabled={likePending}
              onClick={() => {
                setActionError(null);
                if (post.liked) {
                  unlikeMutation.mutate({ path: { id: post.id } });
                } else {
                  likeMutation.mutate({ path: { id: post.id } });
                }
              }}
            >
              <Heart aria-hidden="true" className={cn('size-4', post.liked && 'fill-current')} />
              <span>{post.liked ? 'Curtido' : 'Curtir'}</span>
              <span aria-hidden="true">·</span>
              <span>{likesLabel(post.likeCount)}</span>
            </Button>
          </div>

          {hasActions && (
            <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3">
              {post.canEdit && (
                <Button asChild variant="secondary">
                  <Link to={`/mural/${post.id}/editar`}>Editar</Link>
                </Button>
              )}
              {post.canPin && (
                <Button
                  type="button"
                  variant="secondary"
                  disabled={pinPending}
                  onClick={() => {
                    setActionError(null);
                    if (post.pinnedAt !== null) {
                      unpinMutation.mutate({ path: { id: post.id } });
                    } else {
                      pinMutation.mutate({ path: { id: post.id } });
                    }
                  }}
                >
                  {post.pinnedAt !== null ? UNPIN_ACTION_LABEL : PIN_ACTION_LABEL}
                </Button>
              )}
              {post.canManageComments && (
                <Button
                  type="button"
                  variant="secondary"
                  disabled={commentsTogglePending}
                  onClick={() => {
                    setActionError(null);
                    if (post.commentsOpen) {
                      closeCommentsMutation.mutate({ path: { id: post.id } });
                    } else {
                      openCommentsMutation.mutate({ path: { id: post.id } });
                    }
                  }}
                >
                  {post.commentsOpen ? CLOSE_COMMENTS_LABEL : OPEN_COMMENTS_LABEL}
                </Button>
              )}
              {post.canDelete && (
                <Button
                  type="button"
                  variant="secondary"
                  className="border-danger text-danger hover:bg-muted"
                  onClick={() => {
                    setDeleteError(null);
                    setConfirmDelete(true);
                  }}
                >
                  {DELETE_POST_LABEL}
                </Button>
              )}
            </div>
          )}

          {actionError && <FormError>{actionError}</FormError>}
        </Card>
      </article>

      {post.type === 'poll' && post.poll && <PostPollBlock postId={post.id} poll={post.poll} />}

      <PostCommentsSection postId={post.id} commentsOpen={post.commentsOpen} />

      {confirmDelete && (
        <Dialog
          title="Excluir publicação?"
          role="alertdialog"
          onClose={() => {
            if (!deletePostMutation.isPending) {
              setConfirmDelete(false);
              setDeleteError(null);
            }
          }}
        >
          <div className="flex flex-col gap-4">
            <p className="text-sm text-foreground">
              Tem certeza de que deseja excluir &ldquo;{post.title}&rdquo;?
            </p>
            {deleteError && <FormError>{deleteError}</FormError>}
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button
                type="button"
                variant="secondary"
                disabled={deletePostMutation.isPending}
                onClick={() => {
                  setConfirmDelete(false);
                  setDeleteError(null);
                }}
              >
                Cancelar
              </Button>
              <Button
                type="button"
                disabled={deletePostMutation.isPending}
                onClick={() => deletePostMutation.mutate({ path: { id: post.id } })}
              >
                {deletePostMutation.isPending ? 'Excluindo…' : 'Excluir'}
              </Button>
            </div>
          </div>
        </Dialog>
      )}
    </div>
  );
}
