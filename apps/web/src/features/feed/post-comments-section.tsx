import {
  deleteApiPostsByIdCommentsByCommentIdMutation,
  getApiPostsByIdCommentsInfiniteOptions,
  getApiPostsByIdCommentsInfiniteQueryKey,
  getApiPostsByIdQueryKey,
  getApiPostsInfiniteQueryKey,
  patchApiPostsByIdCommentsByCommentIdMutation,
  postApiPostsByIdCommentsMutation,
  type PostComment,
} from '@escolinha/api-client';
import { POST_COMMENT_MAX_LENGTH } from '@escolinha/shared';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useId, useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { useCurrentActor } from '@/features/auth/use-current-actor';
import { FormError, LoadingNote, RetryNote } from '@/features/groups/ui-parts';
import { formatDateTime } from '@/lib/format-date-time';
import { canModerateComments } from './access';
import {
  COMMENT_DELETE_ERROR,
  COMMENT_DELETED_LABEL,
  COMMENT_SAVE_ERROR,
  COMMENT_SEND_ERROR,
  COMMENTS_CLOSED_LABEL,
  COMMENTS_EMPTY_LABEL,
  COMMENTS_LOAD_ERROR,
  COMMENTS_TITLE,
  EDITED_LABEL,
  feedErrorMessage,
  LOAD_MORE_LABEL,
  LOADING_MORE_LABEL,
} from './labels';

const TEXTAREA_CLASS =
  'w-full rounded-md border border-border bg-background px-3 py-2 text-base text-foreground placeholder:text-muted-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-50';

function CommentTextarea({
  label,
  value,
  disabled,
  placeholder,
  onChange,
}: {
  label: string;
  value: string;
  disabled: boolean;
  placeholder?: string;
  onChange: (value: string) => void;
}) {
  const inputId = useId();
  const countId = useId();

  return (
    <div className="flex flex-col gap-1">
      <Label htmlFor={inputId}>{label}</Label>
      <textarea
        id={inputId}
        rows={3}
        maxLength={POST_COMMENT_MAX_LENGTH}
        aria-describedby={countId}
        placeholder={placeholder}
        className={TEXTAREA_CLASS}
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
      />
      <p id={countId} className="self-end text-xs text-muted-foreground">
        {value.length}/{POST_COMMENT_MAX_LENGTH}
      </p>
    </div>
  );
}

function CommentEditForm({
  initialBody,
  pending,
  errorMessage,
  onSave,
  onCancel,
}: {
  initialBody: string;
  pending: boolean;
  errorMessage: string | null;
  onSave: (body: string) => void;
  onCancel: () => void;
}) {
  const [text, setText] = useState(initialBody);

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const trimmed = text.trim();
    if (!trimmed) return;
    onSave(trimmed);
  }

  return (
    <form noValidate onSubmit={handleSubmit} className="flex flex-col gap-2">
      <CommentTextarea
        label="Editar comentário"
        value={text}
        disabled={pending}
        onChange={setText}
      />
      {errorMessage && <FormError>{errorMessage}</FormError>}
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button type="button" variant="secondary" disabled={pending} onClick={onCancel}>
          Cancelar
        </Button>
        <Button type="submit" disabled={pending || text.trim().length === 0}>
          {pending ? 'Salvando…' : 'Salvar'}
        </Button>
      </div>
    </form>
  );
}

export function PostCommentsSection({
  postId,
  commentsOpen,
}: {
  postId: string;
  commentsOpen: boolean;
}) {
  const { actor, user } = useCurrentActor();
  const queryClient = useQueryClient();
  const headingId = useId();
  const currentUserId = user?.id ?? null;
  const canModerate = canModerateComments(actor);

  const [draft, setDraft] = useState('');
  const [recentComments, setRecentComments] = useState<PostComment[]>([]);
  const [createError, setCreateError] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editError, setEditError] = useState<string | null>(null);
  const [confirmTarget, setConfirmTarget] = useState<{
    comment: PostComment;
    isOwn: boolean;
  } | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const commentsQuery = useInfiniteQuery({
    ...getApiPostsByIdCommentsInfiniteOptions({ path: { id: postId } }),
    initialPageParam: { path: { id: postId } },
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
    retry: false,
  });

  function refreshCommentsAndPost() {
    void queryClient.invalidateQueries({
      queryKey: getApiPostsByIdCommentsInfiniteQueryKey({ path: { id: postId } }),
    });
    void queryClient.invalidateQueries({
      queryKey: getApiPostsByIdQueryKey({ path: { id: postId } }),
    });
    void queryClient.invalidateQueries({
      queryKey: getApiPostsInfiniteQueryKey(),
    });
  }

  const createMutation = useMutation({
    ...postApiPostsByIdCommentsMutation(),
    onSuccess: (created) => {
      setDraft('');
      setCreateError(null);
      setRecentComments((current) =>
        current.some((item) => item.id === created.id) ? current : [...current, created],
      );
      refreshCommentsAndPost();
    },
    onError: (error) => {
      setCreateError(feedErrorMessage(error, COMMENT_SEND_ERROR));
    },
  });

  const editMutation = useMutation({
    ...patchApiPostsByIdCommentsByCommentIdMutation(),
    onSuccess: (updated) => {
      setEditingId(null);
      setEditError(null);
      setRecentComments((current) =>
        current.map((item) => (item.id === updated.id ? updated : item)),
      );
      refreshCommentsAndPost();
    },
    onError: (error) => {
      setEditError(feedErrorMessage(error, COMMENT_SAVE_ERROR));
    },
  });

  const deleteMutation = useMutation({
    ...deleteApiPostsByIdCommentsByCommentIdMutation(),
    onSuccess: (updated) => {
      setConfirmTarget(null);
      setDeleteError(null);
      setRecentComments((current) =>
        current.map((item) => (item.id === updated.id ? updated : item)),
      );
      refreshCommentsAndPost();
    },
    onError: (error) => {
      setDeleteError(feedErrorMessage(error, COMMENT_DELETE_ERROR));
    },
  });

  function handleCreateSubmit(event: FormEvent) {
    event.preventDefault();
    const trimmed = draft.trim();
    if (!trimmed) return;
    setCreateError(null);
    createMutation.mutate({
      path: { id: postId },
      body: { body: trimmed },
    });
  }

  const pageItems = commentsQuery.data?.pages.flatMap((page) => page.items) ?? [];
  const loadedIds = new Set(pageItems.map((comment) => comment.id));
  const items = [...pageItems, ...recentComments.filter((comment) => !loadedIds.has(comment.id))];

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-4">
      <h2 id={headingId} className="text-lg font-semibold text-foreground">
        {COMMENTS_TITLE}
      </h2>

      {commentsQuery.isError && !commentsQuery.data ? (
        <RetryNote message={COMMENTS_LOAD_ERROR} onRetry={() => void commentsQuery.refetch()} />
      ) : commentsQuery.isPending || !commentsQuery.data ? (
        <LoadingNote />
      ) : items.length === 0 ? (
        <p className="text-sm text-muted-foreground">{COMMENTS_EMPTY_LABEL}</p>
      ) : (
        <div className="flex flex-col gap-3">
          <ul aria-label={COMMENTS_TITLE} className="flex flex-col gap-3">
            {items.map((comment) => {
              const isDeleted = comment.deletedAt !== null;
              const isOwn = currentUserId !== null && comment.author.userId === currentUserId;
              const isEditing = editingId === comment.id;
              const showEdit = !isDeleted && isOwn && comment.canEdit;
              const showOwnDelete = !isDeleted && isOwn && comment.canDelete;
              const showModerateRemove = !isDeleted && !isOwn && comment.canDelete && canModerate;

              return (
                <li key={comment.id} className="min-w-0">
                  <Card className="flex flex-col gap-2">
                    <p className="text-sm text-muted-foreground">
                      <span className="font-medium text-foreground">{comment.author.name}</span> ·{' '}
                      {formatDateTime(comment.createdAt)}
                      {!isDeleted && comment.editedAt !== null ? ` · ${EDITED_LABEL}` : ''}
                    </p>

                    {isDeleted ? (
                      <p className="text-sm italic text-muted-foreground">
                        {COMMENT_DELETED_LABEL}
                      </p>
                    ) : isEditing ? (
                      <CommentEditForm
                        initialBody={comment.body ?? ''}
                        pending={editMutation.isPending}
                        errorMessage={editError}
                        onSave={(body) => {
                          setEditError(null);
                          editMutation.mutate({
                            path: { id: postId, commentId: comment.id },
                            body: { body },
                          });
                        }}
                        onCancel={() => {
                          setEditingId(null);
                          setEditError(null);
                        }}
                      />
                    ) : (
                      <>
                        <p className="whitespace-pre-line text-sm text-foreground [overflow-wrap:anywhere]">
                          {comment.body}
                        </p>
                        {(showEdit || showOwnDelete || showModerateRemove) && (
                          <div className="flex flex-wrap gap-2 pt-1">
                            {showEdit && (
                              <Button
                                type="button"
                                variant="secondary"
                                onClick={() => {
                                  setEditError(null);
                                  setEditingId(comment.id);
                                }}
                              >
                                Editar
                              </Button>
                            )}
                            {showOwnDelete && (
                              <Button
                                type="button"
                                variant="secondary"
                                className="border-danger text-danger hover:bg-muted"
                                onClick={() => {
                                  setDeleteError(null);
                                  setConfirmTarget({ comment, isOwn: true });
                                }}
                              >
                                Excluir
                              </Button>
                            )}
                            {showModerateRemove && (
                              <Button
                                type="button"
                                variant="secondary"
                                className="border-danger text-danger hover:bg-muted"
                                onClick={() => {
                                  setDeleteError(null);
                                  setConfirmTarget({ comment, isOwn: false });
                                }}
                              >
                                Remover
                              </Button>
                            )}
                          </div>
                        )}
                      </>
                    )}
                  </Card>
                </li>
              );
            })}
          </ul>

          {commentsQuery.isFetchNextPageError && (
            <RetryNote
              message={COMMENTS_LOAD_ERROR}
              onRetry={() => void commentsQuery.fetchNextPage()}
            />
          )}

          {commentsQuery.hasNextPage && (
            <Button
              type="button"
              variant="secondary"
              disabled={commentsQuery.isFetchingNextPage}
              onClick={() => void commentsQuery.fetchNextPage()}
              className="w-full sm:w-auto sm:self-center"
            >
              {commentsQuery.isFetchingNextPage ? LOADING_MORE_LABEL : LOAD_MORE_LABEL}
            </Button>
          )}
        </div>
      )}

      {commentsOpen ? (
        <Card>
          <form noValidate onSubmit={handleCreateSubmit} className="flex flex-col gap-3">
            <CommentTextarea
              label="Novo comentário"
              value={draft}
              disabled={createMutation.isPending}
              placeholder="Escreva seu comentário…"
              onChange={(value) => {
                setCreateError(null);
                setDraft(value);
              }}
            />
            {createError && <FormError>{createError}</FormError>}
            <div className="flex justify-end">
              <Button
                type="submit"
                disabled={createMutation.isPending || draft.trim().length === 0}
                className="w-full sm:w-auto"
              >
                {createMutation.isPending ? 'Enviando…' : 'Comentar'}
              </Button>
            </div>
          </form>
        </Card>
      ) : (
        <p className="rounded-md border border-border bg-muted px-3 py-2 text-sm text-muted-foreground">
          {COMMENTS_CLOSED_LABEL}
        </p>
      )}

      {confirmTarget && (
        <Dialog
          title={confirmTarget.isOwn ? 'Excluir comentário?' : 'Remover comentário?'}
          role="alertdialog"
          onClose={() => {
            if (!deleteMutation.isPending) {
              setConfirmTarget(null);
              setDeleteError(null);
            }
          }}
        >
          <div className="flex flex-col gap-4">
            <p className="text-sm text-foreground">
              {confirmTarget.isOwn
                ? 'Seu comentário será substituído por "Comentário removido".'
                : `Remover o comentário de ${confirmTarget.comment.author.name}? Ele será substituído por "Comentário removido".`}
            </p>
            {deleteError && <FormError>{deleteError}</FormError>}
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button
                type="button"
                variant="secondary"
                disabled={deleteMutation.isPending}
                onClick={() => {
                  setConfirmTarget(null);
                  setDeleteError(null);
                }}
              >
                Cancelar
              </Button>
              <Button
                type="button"
                disabled={deleteMutation.isPending}
                onClick={() =>
                  deleteMutation.mutate({
                    path: { id: postId, commentId: confirmTarget.comment.id },
                  })
                }
              >
                {deleteMutation.isPending
                  ? confirmTarget.isOwn
                    ? 'Excluindo…'
                    : 'Removendo…'
                  : confirmTarget.isOwn
                    ? 'Excluir'
                    : 'Remover'}
              </Button>
            </div>
          </div>
        </Dialog>
      )}
    </section>
  );
}
