import {
  deleteApiPostsByIdVoteMutation,
  getApiPostsByIdQueryKey,
  getApiPostsInfiniteQueryKey,
  postApiPostsByIdCloseMutation,
  putApiPostsByIdVoteMutation,
  type PostDetail,
  type PostPollDetail,
} from '@escolinha/api-client';
import { feedErrorLabels } from '@escolinha/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useId, useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { toast } from '@/components/ui/sonner';
import { readApiError } from '@/features/auth/api-error';
import { FormError } from '@/features/groups/ui-parts';
import { formatDateTime } from '@/lib/format-date-time';
import {
  feedErrorMessage,
  OPEN_POLL_LABEL,
  POLL_CHANGE_VOTE_LABEL,
  POLL_CLOSE_ERROR,
  POLL_CLOSE_LABEL,
  POLL_TITLE,
  POLL_VOTE_ERROR,
  POLL_VOTE_LABEL,
  POLL_WITHDRAW_ERROR,
  POLL_WITHDRAW_VOTE_LABEL,
  votersLabel,
  votesLabel,
} from './labels';

function votePercentage(voteCount: number, totalVoters: number | null): number {
  if (!totalVoters || totalVoters <= 0) return 0;
  return Math.min(100, Math.round((voteCount / totalVoters) * 100));
}

export function PostPollBlock({ postId, poll }: { postId: string; poll: PostPollDetail }) {
  const queryClient = useQueryClient();
  const groupName = useId();
  const headingId = useId();
  const myOptionKey = poll.myOptionIds.join(',');

  const [selectedIds, setSelectedIds] = useState<string[]>(poll.myOptionIds);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [confirmClose, setConfirmClose] = useState(false);
  const [closeError, setCloseError] = useState<string | null>(null);

  useEffect(() => {
    setSelectedIds(myOptionKey ? myOptionKey.split(',') : []);
  }, [myOptionKey]);

  const sortedOptions = [...poll.options].sort((a, b) => a.position - b.position);
  const hasVoted = poll.myOptionIds.length > 0;
  const showVoteControls = poll.canVote && poll.isOpen;

  function applyPollUpdate(updatedPoll: PostPollDetail) {
    queryClient.setQueryData<PostDetail>(
      getApiPostsByIdQueryKey({ path: { id: postId } }),
      (current) => (current ? { ...current, poll: updatedPoll } : current),
    );
    void queryClient.invalidateQueries({
      queryKey: getApiPostsByIdQueryKey({ path: { id: postId } }),
    });
  }

  function handleVoteError(error: unknown, fallback: string) {
    toast.error(feedErrorMessage(error, fallback));
    if (readApiError(error)?.code === 'poll_closed') {
      void queryClient.invalidateQueries({
        queryKey: getApiPostsByIdQueryKey({ path: { id: postId } }),
      });
      void queryClient.invalidateQueries({ queryKey: getApiPostsInfiniteQueryKey() });
    }
  }

  const voteMutation = useMutation({
    ...putApiPostsByIdVoteMutation(),
    onSuccess: (updatedPoll) => {
      setErrorMessage(null);
      applyPollUpdate(updatedPoll);
    },
    onError: (error) => {
      handleVoteError(error, POLL_VOTE_ERROR);
    },
  });

  const withdrawMutation = useMutation({
    ...deleteApiPostsByIdVoteMutation(),
    onSuccess: (updatedPoll) => {
      setErrorMessage(null);
      setSelectedIds([]);
      applyPollUpdate(updatedPoll);
    },
    onError: (error) => {
      handleVoteError(error, POLL_WITHDRAW_ERROR);
    },
  });

  const closeMutation = useMutation({
    ...postApiPostsByIdCloseMutation(),
    onSuccess: (updatedPost) => {
      setErrorMessage(null);
      setConfirmClose(false);
      queryClient.setQueryData<PostDetail>(
        getApiPostsByIdQueryKey({ path: { id: postId } }),
        updatedPost,
      );
      void queryClient.invalidateQueries({
        queryKey: getApiPostsByIdQueryKey({ path: { id: postId } }),
      });
      void queryClient.invalidateQueries({ queryKey: getApiPostsInfiniteQueryKey() });
    },
    onError: (error) => {
      // The confirmation dialog is open: the refusal is shown in it.
      setCloseError(feedErrorMessage(error, POLL_CLOSE_ERROR));
    },
  });

  const busy = voteMutation.isPending || withdrawMutation.isPending || closeMutation.isPending;

  function handleOptionToggle(optionId: string) {
    setErrorMessage(null);
    if (poll.multiple) {
      setSelectedIds((current) =>
        current.includes(optionId)
          ? current.filter((id) => id !== optionId)
          : [...current, optionId],
      );
    } else {
      setSelectedIds([optionId]);
    }
  }

  function handleVoteSubmit(event: FormEvent) {
    event.preventDefault();
    if (selectedIds.length === 0) {
      setErrorMessage(feedErrorLabels.invalid_vote);
      return;
    }
    setErrorMessage(null);
    voteMutation.mutate({
      path: { id: postId },
      body: { optionIds: selectedIds },
    });
  }

  const closedIso = poll.closedAt ?? poll.closesAt;
  const statusText = poll.isOpen
    ? poll.closesAt
      ? `${OPEN_POLL_LABEL} · encerra em ${formatDateTime(poll.closesAt)}`
      : OPEN_POLL_LABEL
    : closedIso
      ? `Enquete encerrada em ${formatDateTime(closedIso)}`
      : 'Enquete encerrada';

  const content = (
    <>
      <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
        <h2 id={headingId} className="text-lg font-semibold text-foreground">
          {POLL_TITLE}
        </h2>
        <p className="text-sm text-muted-foreground">{statusText}</p>
      </div>

      {showVoteControls && (
        <p className="text-xs text-muted-foreground">
          {poll.multiple ? 'Escolha uma ou mais opções.' : 'Escolha uma opção.'}
        </p>
      )}

      <ul aria-label="Opções da enquete" className="flex flex-col gap-3">
        {sortedOptions.map((option) => {
          const checked = selectedIds.includes(option.id);
          const voteCount = option.voteCount;
          const pct = voteCount !== null ? votePercentage(voteCount, poll.totalVoters) : 0;
          const voters =
            poll.view === 'full'
              ? (poll.options.find((item) => item.id === option.id)?.voters ?? [])
              : [];

          return (
            <li
              key={option.id}
              className="flex flex-col gap-1.5 rounded-md border border-border p-3"
            >
              {showVoteControls ? (
                <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm font-medium text-foreground">
                  <input
                    type={poll.multiple ? 'checkbox' : 'radio'}
                    name={groupName}
                    value={option.id}
                    checked={checked}
                    disabled={busy}
                    onChange={() => handleOptionToggle(option.id)}
                    className="size-4 shrink-0 accent-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                  />
                  <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{option.label}</span>
                </label>
              ) : (
                <p className="text-sm font-medium text-foreground [overflow-wrap:anywhere]">
                  {option.label}
                </p>
              )}

              {voteCount !== null && (
                <div className="flex flex-col gap-1">
                  <div
                    role="progressbar"
                    aria-label={`Resultado de ${option.label}`}
                    aria-valuenow={pct}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    className="h-2 w-full overflow-hidden rounded-full bg-muted"
                  >
                    <div
                      className="h-full rounded-full bg-primary transition-all"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {votesLabel(voteCount)} ({pct}%)
                  </p>
                </div>
              )}

              {voters.length > 0 && (
                <p className="text-xs text-muted-foreground [overflow-wrap:anywhere]">
                  Votaram: {voters.map((voter) => voter.name).join(', ')}
                </p>
              )}
            </li>
          );
        })}
      </ul>

      {poll.totalVoters !== null && (
        <p className="text-xs text-muted-foreground">{votersLabel(poll.totalVoters)}</p>
      )}

      {errorMessage && <FormError>{errorMessage}</FormError>}

      {(showVoteControls || (poll.canClose && poll.isOpen)) && (
        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
          {showVoteControls && (
            <Button type="submit" disabled={busy}>
              {voteMutation.isPending
                ? 'Enviando…'
                : hasVoted
                  ? POLL_CHANGE_VOTE_LABEL
                  : POLL_VOTE_LABEL}
            </Button>
          )}
          {showVoteControls && hasVoted && (
            <Button
              type="button"
              variant="secondary"
              disabled={busy}
              onClick={() => {
                setErrorMessage(null);
                withdrawMutation.mutate({ path: { id: postId } });
              }}
            >
              {withdrawMutation.isPending ? 'Retirando…' : POLL_WITHDRAW_VOTE_LABEL}
            </Button>
          )}
          {poll.canClose && poll.isOpen && (
            <Button
              type="button"
              variant="secondary"
              disabled={busy}
              onClick={() => {
                setErrorMessage(null);
                setCloseError(null);
                setConfirmClose(true);
              }}
              className="sm:ml-auto"
            >
              {POLL_CLOSE_LABEL}
            </Button>
          )}
        </div>
      )}
    </>
  );

  return (
    <section aria-labelledby={headingId}>
      <Card>
        <form noValidate onSubmit={handleVoteSubmit} className="flex flex-col gap-3">
          {content}
        </form>
      </Card>

      {confirmClose && (
        <Dialog
          title="Encerrar enquete?"
          role="alertdialog"
          onClose={() => {
            if (!closeMutation.isPending) setConfirmClose(false);
          }}
        >
          <div className="flex flex-col gap-4">
            <p className="text-sm text-foreground">
              Após encerrar, ninguém poderá votar ou alterar o voto.
            </p>
            {closeError && <FormError>{closeError}</FormError>}
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button
                type="button"
                variant="secondary"
                disabled={closeMutation.isPending}
                onClick={() => setConfirmClose(false)}
              >
                Cancelar
              </Button>
              <Button
                type="button"
                disabled={closeMutation.isPending}
                onClick={() => closeMutation.mutate({ path: { id: postId } })}
              >
                {closeMutation.isPending ? 'Encerrando…' : POLL_CLOSE_LABEL}
              </Button>
            </div>
          </div>
        </Dialog>
      )}
    </section>
  );
}
