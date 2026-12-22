import {
  deleteApiAssignmentsByIdFeedbackByAthleteIdCommentsByCommentIdMutation,
  getApiAssignmentsByIdFeedbackByAthleteIdCommentsOptions,
  patchApiAssignmentsByIdFeedbackByAthleteIdCommentsByCommentIdMutation,
  postApiAssignmentsByIdFeedbackByAthleteIdCommentsMutation,
  type FeedbackComment,
} from '@escolinha/api-client';
import { MAX_COMMENT_LENGTH } from '@escolinha/shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useEffect, useId, useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { toast } from '@/components/ui/sonner';
import { messageForError, readApiError } from '@/features/auth/api-error';
import { FormError, LoadingNote, RetryNote } from '@/features/groups/ui-parts';
import { formatDateTime } from '@/lib/format-date-time';
import { TEXTAREA_CLASS } from './form-parts';
import { useRefreshNews, useRefreshThread } from './use-refresh-feedback';

const LOAD_ERROR = 'Não foi possível carregar os comentários.';
const SEND_ERROR = 'Não foi possível enviar o comentário. Tente novamente.';
const SAVE_ERROR = 'Não foi possível salvar o comentário. Tente novamente.';
const DELETE_ERROR = 'Não foi possível excluir o comentário. Tente novamente.';

/** The refusals whose pt-BR message the API writes; each means the thread on screen is old. */
const REFUSALS = [
  'comment_deleted',
  'comment_locked',
  'comment_not_author',
  'comment_not_found',
  'comment_read_only',
  'feedback_not_found',
];

const isRefusal = (error: unknown) => REFUSALS.includes(readApiError(error)?.code ?? '');

/** A labelled box for comment text with its character count. */
function CommentField({
  label,
  value,
  sending,
  onChange,
}: {
  label: string;
  value: string;
  /** Locks the box: a success empties or closes it, so nothing may be typed meanwhile. */
  sending: boolean;
  onChange: (value: string) => void;
}) {
  const id = useId();
  const countId = useId();
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      <textarea
        id={id}
        rows={3}
        maxLength={MAX_COMMENT_LENGTH}
        aria-describedby={countId}
        className={TEXTAREA_CLASS}
        value={value}
        disabled={sending}
        onChange={(event) => onChange(event.target.value)}
      />
      <p id={countId} className="self-end text-xs text-muted-foreground">
        {value.length}/{MAX_COMMENT_LENGTH}
      </p>
    </div>
  );
}

function EditForm({
  initial,
  pending,
  onSave,
  onCancel,
}: {
  initial: string;
  pending: boolean;
  onSave: (body: string) => void;
  onCancel: () => void;
}) {
  const [text, setText] = useState(initial);

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    onSave(text.trim());
  }

  return (
    <form noValidate onSubmit={onSubmit} className="flex flex-col gap-2">
      <CommentField label="Editar comentário" value={text} sending={pending} onChange={setText} />
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button type="button" variant="secondary" onClick={onCancel}>
          Cancelar
        </Button>
        <Button type="submit" disabled={pending || text.trim() === ''}>
          {pending ? 'Salvando…' : 'Salvar'}
        </Button>
      </div>
    </form>
  );
}

/** One comment, with what the API says about it: nothing here decides who may change it. */
function CommentItem({
  comment,
  editing,
  saving,
  onEdit,
  onSave,
  onCancel,
  onDelete,
}: {
  comment: FeedbackComment;
  editing: boolean;
  saving: boolean;
  onEdit: () => void;
  onSave: (body: string) => void;
  onCancel: () => void;
  onDelete: () => void;
}) {
  const headerId = useId();
  return (
    <li aria-labelledby={headerId} className="flex flex-col gap-2 rounded-lg bg-muted p-3 text-sm">
      <p id={headerId} className="flex flex-wrap items-baseline gap-x-2">
        <span className="min-w-0 wrap-anywhere font-semibold">{comment.author.name}</span>{' '}
        <time dateTime={comment.createdAt} className="text-xs text-muted-foreground">
          {formatDateTime(comment.createdAt)}
        </time>{' '}
        {comment.editedAt !== null && (
          <span className="text-xs text-muted-foreground">editado</span>
        )}
      </p>
      {editing && comment.body !== null ? (
        <EditForm initial={comment.body} pending={saving} onSave={onSave} onCancel={onCancel} />
      ) : (
        <>
          {comment.body === null ? (
            <p className="italic text-muted-foreground">Mensagem apagada</p>
          ) : (
            <p className="whitespace-pre-line wrap-anywhere">{comment.body}</p>
          )}
          {(comment.canEdit || comment.canDelete) && (
            <div className="flex flex-wrap justify-end gap-2">
              {comment.canEdit && (
                <Button
                  type="button"
                  variant="secondary"
                  aria-describedby={headerId}
                  onClick={onEdit}
                >
                  Editar
                </Button>
              )}
              {comment.canDelete && (
                <Button
                  type="button"
                  variant="secondary"
                  aria-describedby={headerId}
                  className="text-danger"
                  onClick={onDelete}
                >
                  Excluir
                </Button>
              )}
            </div>
          )}
        </>
      )}
    </li>
  );
}

/**
 * The comment thread under a sent answer (M5-D12, DEV-172), for the family and for the coach.
 * `canPost`, `canEdit`, `canDelete`, `editedAt`, `deletedAt` and the null `body` are shown as the
 * API sends them. Loading the thread marks it read there, so the news counts are refetched after.
 */
export function CommentThread({
  assignmentId,
  athleteId,
}: {
  assignmentId: string;
  athleteId: string;
}) {
  const path = { id: assignmentId, athleteId };
  const query = useQuery({
    ...getApiAssignmentsByIdFeedbackByAthleteIdCommentsOptions({ path }),
    retry: false,
    refetchOnMount: 'always',
  });
  const refreshNews = useRefreshNews();
  const read = query.isFetchedAfterMount && query.data !== undefined;
  useEffect(() => {
    if (read) void refreshNews();
  }, [read, query.dataUpdatedAt, refreshNews]);

  const refresh = useRefreshThread();
  // On the hooks and not on `mutate`: this runs even when a dialog was closed while sending.
  const settled = { onSettled: () => void refresh() };
  const post = useMutation({
    ...postApiAssignmentsByIdFeedbackByAthleteIdCommentsMutation(),
    ...settled,
  });
  const edit = useMutation({
    ...patchApiAssignmentsByIdFeedbackByAthleteIdCommentsByCommentIdMutation(),
    ...settled,
  });
  const remove = useMutation({
    ...deleteApiAssignmentsByIdFeedbackByAthleteIdCommentsByCommentIdMutation(),
    ...settled,
  });

  const [draft, setDraft] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  /**
   * A failed send or edit is a toast; a failed delete stays in its confirmation dialog, unless
   * the refusal closes the dialog (the comment changed), then it is a toast too.
   */
  function refused(error: unknown, fallback: string, inDialog = false) {
    const message = messageForError(error, REFUSALS, fallback);
    if (isRefusal(error)) {
      setEditingId(null);
      setDeletingId(null);
      toast.error(message);
    } else if (inDialog) {
      setProblem(message);
    } else {
      toast.error(message);
    }
  }

  function send(event: FormEvent) {
    event.preventDefault();
    setProblem(null);
    post.mutate(
      { path, body: { body: draft.trim() } },
      { onSuccess: () => setDraft(''), onError: (error) => refused(error, SEND_ERROR) },
    );
  }

  function save(commentId: string, body: string) {
    setProblem(null);
    edit.mutate(
      { path: { ...path, commentId }, body: { body } },
      { onSuccess: () => setEditingId(null), onError: (error) => refused(error, SAVE_ERROR) },
    );
  }

  function confirmDelete(commentId: string) {
    setProblem(null);
    remove.mutate(
      { path: { ...path, commentId } },
      {
        onSuccess: () => setDeletingId(null),
        onError: (error) => refused(error, DELETE_ERROR, true),
      },
    );
  }

  function closeDelete() {
    setDeletingId(null);
    setProblem(null);
  }

  if (query.isPending) return <LoadingNote />;
  if (query.data === undefined) {
    return <RetryNote message={LOAD_ERROR} onRetry={() => void query.refetch()} />;
  }
  const { canPost, comments } = query.data;

  return (
    <div className="flex flex-col gap-3">
      {comments.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nenhum comentário ainda.</p>
      ) : (
        <ul aria-label="Comentários" className="flex flex-col gap-2">
          {comments.map((comment) => (
            <CommentItem
              key={comment.id}
              comment={comment}
              editing={comment.canEdit && editingId === comment.id}
              saving={edit.isPending}
              onEdit={() => {
                setProblem(null);
                setEditingId(comment.id);
              }}
              onSave={(body) => save(comment.id, body)}
              onCancel={() => {
                setProblem(null);
                setEditingId(null);
              }}
              onDelete={() => {
                setProblem(null);
                setDeletingId(comment.id);
              }}
            />
          ))}
        </ul>
      )}
      {canPost ? (
        <form noValidate onSubmit={send} className="flex flex-col gap-2">
          <CommentField
            label="Escreva um comentário"
            value={draft}
            sending={post.isPending}
            onChange={setDraft}
          />
          <Button
            type="submit"
            variant="secondary"
            className="sm:self-end"
            disabled={post.isPending || draft.trim() === ''}
          >
            {post.isPending ? 'Enviando…' : 'Enviar comentário'}
          </Button>
        </form>
      ) : (
        <p className="text-sm text-muted-foreground">
          Você pode acompanhar a conversa, mas não comentar.
        </p>
      )}
      {deletingId !== null && (
        <Dialog title="Excluir este comentário?" role="alertdialog" onClose={closeDelete}>
          <div className="flex flex-col gap-4">
            <p className="text-sm">
              A mensagem sai da conversa e no lugar aparece “Mensagem apagada”. Isso não poderá ser
              desfeito.
            </p>
            {problem !== null && <FormError>{problem}</FormError>}
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button type="button" variant="secondary" onClick={closeDelete}>
                Cancelar
              </Button>
              <Button
                type="button"
                disabled={remove.isPending}
                onClick={() => confirmDelete(deletingId)}
              >
                {remove.isPending ? 'Excluindo…' : 'Excluir'}
              </Button>
            </div>
          </div>
        </Dialog>
      )}
    </div>
  );
}
