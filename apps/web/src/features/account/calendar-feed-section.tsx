import {
  deleteApiMeCalendarFeedMutation,
  getApiMeCalendarFeedOptions,
  getApiMeCalendarFeedQueryKey,
  postApiMeCalendarFeedMutation,
} from '@escolinha/api-client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { FormError, LoadingNote, RetryNote, StatusNote } from '@/features/groups/ui-parts';
import { formatDateTime } from '@/lib/format-date-time';

const LOAD_ERROR = 'Não foi possível carregar a sua agenda.';
const CREATE_ERROR = 'Não foi possível criar o link. Tente novamente.';
const REVOKE_ERROR = 'Não foi possível desativar o link. Tente novamente.';

/** The help of M7-D13: where Google accepts the link, how it refreshes, what it carries. */
function Help() {
  return (
    <ul className="flex list-disc flex-col gap-1 pl-5 text-sm text-muted-foreground">
      <li>
        O Google só aceita adicionar uma agenda por link no computador (Google Agenda › Outras
        agendas › De um URL); depois ela aparece também no aplicativo do celular.
      </li>
      <li>
        O Google atualiza a agenda sozinho, de tempos em tempos: uma mudança pode levar horas para
        aparecer.
      </li>
      <li>Só aparecem os eventos abertos, nunca participantes nem respostas.</li>
      <li>O link é pessoal: quem tiver o link vê a agenda. Não compartilhe.</li>
    </ul>
  );
}

function ConfirmDialog({
  title,
  text,
  confirmLabel,
  pending,
  onConfirm,
  onClose,
}: {
  title: string;
  text: string;
  confirmLabel: string;
  pending: boolean;
  onConfirm: () => void;
  onClose: () => void;
}) {
  return (
    <Dialog role="alertdialog" title={title} onClose={onClose}>
      <div className="flex flex-col gap-4">
        <p className="text-sm">{text}</p>
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="button" disabled={pending} onClick={onConfirm}>
            {confirmLabel}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

type Asking = 'renew' | 'revoke' | null;

/**
 * "Agenda no Google" (M7-D13): the caller's own secret calendar link. The server keeps only its
 * hash, so the link is shown once, right after "Criar link" or "Gerar novo link", and is held in
 * this component's state only: it is never cached, stored or shown again after a reload.
 */
export function CalendarFeedSection() {
  const queryClient = useQueryClient();
  const feed = useQuery({ ...getApiMeCalendarFeedOptions(), retry: false });
  const [link, setLink] = useState<string | null>(null);
  const [asking, setAsking] = useState<Asking>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const create = useMutation(postApiMeCalendarFeedMutation());
  const revoke = useMutation(deleteApiMeCalendarFeedMutation());
  const refresh = () => queryClient.invalidateQueries({ queryKey: getApiMeCalendarFeedQueryKey() });

  function issue() {
    setNotice(null);
    setProblem(null);
    create.mutate(
      {},
      {
        onSuccess: (created) => {
          setLink(created.url);
          setAsking(null);
          void refresh();
        },
        onError: () => {
          setAsking(null);
          setProblem(CREATE_ERROR);
        },
      },
    );
  }

  function disable() {
    setNotice(null);
    setProblem(null);
    revoke.mutate(
      {},
      {
        onSuccess: () => {
          setLink(null);
          setAsking(null);
          setNotice('Link desativado.');
          void refresh();
        },
        onError: () => {
          setAsking(null);
          setProblem(REVOKE_ERROR);
        },
      },
    );
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(link ?? '');
      setProblem(null);
      setNotice('Link copiado.');
    } catch {
      setNotice(null);
      setProblem('Não foi possível copiar. Selecione o link e copie.');
    }
  }

  let body;
  if (feed.isError) {
    body = <RetryNote message={LOAD_ERROR} onRetry={() => void feed.refetch()} />;
  } else if (feed.data === undefined) {
    body = <LoadingNote />;
  } else if (!feed.data.active && link === null) {
    body = (
      <>
        <p className="text-muted-foreground">Você ainda não tem um link.</p>
        <Button
          type="button"
          className="w-full sm:w-auto sm:self-start"
          disabled={create.isPending}
          onClick={issue}
        >
          {create.isPending ? 'Criando…' : 'Criar link'}
        </Button>
      </>
    );
  } else {
    body = (
      <>
        {link !== null ? (
          <div className="flex flex-col gap-2">
            <Label htmlFor="calendar-link">Seu link da agenda</Label>
            <Input
              id="calendar-link"
              readOnly
              value={link}
              onFocus={(event) => event.currentTarget.select()}
            />
            <p className="text-sm font-medium">
              Este link aparece só agora. Copie e cole no Google Agenda; depois não dá para ver de
              novo. Se perder, gere um novo.
            </p>
            <Button
              type="button"
              variant="secondary"
              className="w-full sm:w-auto sm:self-start"
              onClick={() => void copy()}
            >
              Copiar link
            </Button>
          </div>
        ) : (
          <p>
            Link ativo desde{' '}
            {feed.data.createdAt ? formatDateTime(feed.data.createdAt) : 'data desconhecida'}. Por
            segurança ele não aparece de novo; para ver um link, gere um novo.
          </p>
        )}
        <div className="flex flex-col gap-2 sm:flex-row">
          <Button
            type="button"
            variant="secondary"
            className="w-full sm:w-auto"
            onClick={() => setAsking('renew')}
          >
            Gerar novo link
          </Button>
          <Button
            type="button"
            variant="secondary"
            className="w-full sm:w-auto"
            onClick={() => setAsking('revoke')}
          >
            Desativar
          </Button>
        </div>
      </>
    );
  }

  return (
    <section aria-labelledby="calendar-title" className="flex flex-col gap-3">
      <h2 id="calendar-title" className="text-lg font-semibold">
        Agenda no Google
      </h2>
      <Help />
      {body}
      {problem && <FormError>{problem}</FormError>}
      {notice && <StatusNote>{notice}</StatusNote>}
      {asking === 'renew' && (
        <ConfirmDialog
          title="Gerar novo link"
          text="O link atual deixa de funcionar na hora: o Google Agenda para de receber as mudanças até você colar o novo link."
          confirmLabel={create.isPending ? 'Gerando…' : 'Gerar novo link'}
          pending={create.isPending}
          onConfirm={issue}
          onClose={() => setAsking(null)}
        />
      )}
      {asking === 'revoke' && (
        <ConfirmDialog
          title="Desativar link"
          text="O link deixa de funcionar na hora e a agenda some do Google Agenda. Você pode criar outro depois."
          confirmLabel={revoke.isPending ? 'Desativando…' : 'Desativar'}
          pending={revoke.isPending}
          onConfirm={disable}
          onClose={() => setAsking(null)}
        />
      )}
    </section>
  );
}
