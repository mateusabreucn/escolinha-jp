import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { errorBody } from '@/test/api-mocks';
import { Toaster } from '@/components/ui/sonner';
import { inToasts } from '@/test/render-routes';
import { server } from '@/test/msw-server';
import { ASSIGNMENT_ID, deferred, mockWrite } from './assignment-fixtures';
import { CommentThread } from './comment-thread';
import { comment, mockThread, thread } from './feedback-fixtures';

const ATHLETE = 'athlete-ana';
const BASE = `/assignments/${ASSIGNMENT_ID}/feedback/${ATHLETE}/comments`;
const LOCKED = 'A equipe já respondeu depois deste comentário. Ele não pode mais ser alterado.';
const DELETED = 'Este comentário foi excluído.';
const READ_ONLY =
  'Como o(a) atleta já tem acesso ao painel, só ele(a) comenta. Você pode acompanhar a conversa.';

function renderThread() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = render(
    <QueryClientProvider client={queryClient}>
      <CommentThread assignmentId={ASSIGNMENT_ID} athleteId={ATHLETE} />
      <Toaster />
    </QueryClientProvider>,
  );
  return { ...view, queryClient, user: userEvent.setup() };
}

const items = async () =>
  within(await screen.findByRole('list', { name: 'Comentários' })).getAllByRole('listitem');
const itemBy = async (name: string) =>
  within(await screen.findByRole('list', { name: 'Comentários' })).getByRole('listitem', {
    name: new RegExp(name),
  });

const mine = comment({
  id: 'comment-mine',
  author: { userId: 'user-ana', name: 'Ana Lima' },
  body: 'Obrigada!',
  createdAt: '2026-12-02T21:30:00.000Z',
  canEdit: true,
  canDelete: true,
});

describe('a comment thread', () => {
  it('shows each comment oldest first with the author name and time only', async () => {
    mockThread(thread([comment(), mine]));
    renderThread();

    const [first, second] = await items();
    expect(first).toHaveTextContent('Caio Treinador');
    expect(first).toHaveTextContent('02/12/2026 18:00');
    expect(first).toHaveTextContent('Boa saída!');
    expect(first).not.toHaveTextContent(/Treinador\(a\)|Responsável|Gestão|Atleta/);
    expect(first).not.toHaveTextContent('editado');
    expect(second).toHaveTextContent('Ana Lima');
    expect(second).toHaveTextContent('Obrigada!');
  });

  it('marks an edited comment and a deleted one', async () => {
    mockThread(
      thread([
        comment({ id: 'c-edited', editedAt: '2026-12-02T22:00:00.000Z' }),
        comment({
          id: 'c-deleted',
          author: { userId: 'user-ana', name: 'Ana Lima' },
          body: null,
          deletedAt: '2026-12-02T22:00:00.000Z',
        }),
      ]),
    );
    renderThread();

    const [edited, deleted] = await items();
    expect(edited).toHaveTextContent('editado');
    expect(deleted).toHaveTextContent('Ana Lima');
    expect(deleted).toHaveTextContent('Mensagem apagada');
    expect(deleted).not.toHaveTextContent('editado');
  });

  it('offers edit and delete only where the API says so', async () => {
    mockThread(
      thread([
        comment({ id: 'c-none' }),
        comment({ id: 'c-edit', author: { userId: 'u1', name: 'Só edita' }, canEdit: true }),
        comment({ id: 'c-delete', author: { userId: 'u2', name: 'Só apaga' }, canDelete: true }),
      ]),
    );
    renderThread();

    const none = await itemBy('Caio Treinador');
    expect(within(none).queryByRole('button')).not.toBeInTheDocument();
    const edit = await itemBy('Só edita');
    expect(within(edit).getByRole('button', { name: 'Editar' })).toBeVisible();
    expect(within(edit).queryByRole('button', { name: 'Excluir' })).not.toBeInTheDocument();
    const remove = await itemBy('Só apaga');
    expect(within(remove).getByRole('button', { name: 'Excluir' })).toBeVisible();
    expect(within(remove).queryByRole('button', { name: 'Editar' })).not.toBeInTheDocument();
  });

  it('wraps a long word inside the card', async () => {
    mockThread(thread([comment({ body: 'a'.repeat(300) })]));
    renderThread();

    expect(await screen.findByText('a'.repeat(300))).toHaveClass('wrap-anywhere');
  });

  it('is read only when the API says the viewer cannot post', async () => {
    mockThread(thread([comment()], false));
    renderThread();

    expect(await screen.findByText('Boa saída!')).toBeVisible();
    expect(screen.getByText('Você pode acompanhar a conversa, mas não comentar.')).toBeVisible();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Enviar comentário' })).not.toBeInTheDocument();
  });

  it('says when nobody commented yet and counts up to 2000 characters', async () => {
    mockThread(thread());
    const { user } = renderThread();

    expect(await screen.findByText('Nenhum comentário ainda.')).toBeVisible();
    const box = screen.getByRole('textbox', { name: 'Escreva um comentário' });
    expect(box).toHaveAttribute('maxlength', '2000');
    expect(box).toHaveAccessibleDescription('0/2000');
    await user.type(box, 'Valeu');
    expect(box).toHaveAccessibleDescription('5/2000');
  });

  it('posts a comment, clears the box and shows it', async () => {
    const { box } = mockThread(thread());
    const calls = mockWrite('post', BASE, {
      status: 201,
      body: mine,
      onSuccess: () => {
        box.thread = thread([mine]);
      },
    });
    const { user } = renderThread();

    const input = await screen.findByRole('textbox', { name: 'Escreva um comentário' });
    expect(screen.getByRole('button', { name: 'Enviar comentário' })).toBeDisabled();
    await user.type(input, '  Obrigada!  ');
    await user.click(screen.getByRole('button', { name: 'Enviar comentário' }));

    expect(await screen.findByRole('list', { name: 'Comentários' })).toHaveTextContent('Obrigada!');
    await waitFor(() => expect(input).toHaveValue(''));
    expect(calls[0]?.body).toEqual({ body: 'Obrigada!' });
  });

  it('keeps the text and reports a failed send', async () => {
    mockThread(thread());
    mockWrite('post', BASE, { status: 500, code: 'internal_error', message: 'segredo' });
    const { user } = renderThread();

    const input = await screen.findByRole('textbox', { name: 'Escreva um comentário' });
    await user.type(input, 'Oi');
    await user.click(screen.getByRole('button', { name: 'Enviar comentário' }));

    expect(await inToasts().findByRole('alert')).toHaveTextContent(
      'Não foi possível enviar o comentário. Tente novamente.',
    );
    expect(input).toHaveValue('Oi');
  });

  it('shows why a post is refused and reloads, turning read only', async () => {
    const { box, calls } = mockThread(thread());
    mockWrite('post', BASE, { status: 403, code: 'comment_read_only', message: READ_ONLY });
    const { user } = renderThread();

    await user.type(await screen.findByRole('textbox', { name: 'Escreva um comentário' }), 'Oi');
    box.thread = thread([], false);
    await user.click(screen.getByRole('button', { name: 'Enviar comentário' }));

    expect(await inToasts().findByRole('alert')).toHaveTextContent(READ_ONLY);
    await waitFor(() => expect(screen.queryByRole('textbox')).not.toBeInTheDocument());
    expect(calls.length).toBeGreaterThan(1);
  });

  it('edits a comment and shows the new text as edited', async () => {
    const { box } = mockThread(thread([mine]));
    const changed = { ...mine, body: 'Muito obrigada!', editedAt: '2026-12-02T22:00:00.000Z' };
    const calls = mockWrite('patch', `${BASE}/comment-mine`, {
      status: 200,
      body: changed,
      onSuccess: () => {
        box.thread = thread([changed]);
      },
    });
    const { user } = renderThread();

    await user.click(within(await itemBy('Ana Lima')).getByRole('button', { name: 'Editar' }));
    const input = screen.getByRole('textbox', { name: 'Editar comentário' });
    expect(input).toHaveValue('Obrigada!');
    expect(input).toHaveAttribute('maxlength', '2000');
    expect(input).toHaveAccessibleDescription('9/2000');
    await user.clear(input);
    await user.type(input, 'Muito obrigada!');
    await user.click(screen.getByRole('button', { name: 'Salvar' }));

    await waitFor(async () => expect(await itemBy('Ana Lima')).toHaveTextContent('editado'));
    expect(await itemBy('Ana Lima')).toHaveTextContent('Muito obrigada!');
    expect(screen.queryByRole('textbox', { name: 'Editar comentário' })).not.toBeInTheDocument();
    expect(calls[0]?.body).toEqual({ body: 'Muito obrigada!' });
  });

  it('cancels an edit without writing', async () => {
    mockThread(thread([mine]));
    const { user } = renderThread();

    await user.click(within(await itemBy('Ana Lima')).getByRole('button', { name: 'Editar' }));
    await user.click(screen.getByRole('button', { name: 'Cancelar' }));

    expect(screen.queryByRole('textbox', { name: 'Editar comentário' })).not.toBeInTheDocument();
    expect(await itemBy('Ana Lima')).toHaveTextContent('Obrigada!');
  });

  it('shows the lock message and reloads the thread on 409 comment_locked', async () => {
    const { box, calls } = mockThread(thread([mine]));
    mockWrite('patch', `${BASE}/comment-mine`, {
      status: 409,
      code: 'comment_locked',
      message: LOCKED,
    });
    const { user } = renderThread();

    await user.click(within(await itemBy('Ana Lima')).getByRole('button', { name: 'Editar' }));
    box.thread = thread([
      comment({ body: 'Respondi' }),
      { ...mine, canEdit: false, canDelete: false },
    ]);
    await user.click(screen.getByRole('button', { name: 'Salvar' }));

    expect(await inToasts().findByRole('alert')).toHaveTextContent(LOCKED);
    expect(await screen.findByText('Respondi')).toBeVisible();
    expect(within(await itemBy('Ana Lima')).queryByRole('button')).not.toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: 'Editar comentário' })).not.toBeInTheDocument();
    expect(calls.length).toBeGreaterThan(1);
  });

  it('asks before deleting, then shows the message as deleted', async () => {
    const { box } = mockThread(thread([mine]));
    const calls = mockWrite('delete', `${BASE}/comment-mine`, {
      status: 204,
      onSuccess: () => {
        box.thread = thread([
          {
            ...mine,
            body: null,
            deletedAt: '2026-12-02T22:00:00.000Z',
            canEdit: false,
            canDelete: false,
          },
        ]);
      },
    });
    const { user } = renderThread();

    await user.click(within(await itemBy('Ana Lima')).getByRole('button', { name: 'Excluir' }));
    const dialog = screen.getByRole('alertdialog', { name: 'Excluir este comentário?' });
    expect(calls).toHaveLength(0);
    await user.click(within(dialog).getByRole('button', { name: 'Excluir' }));

    expect(await screen.findByText('Mensagem apagada')).toBeVisible();
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(calls).toHaveLength(1);
  });

  it('shows why a delete is refused on 409 comment_deleted and reloads', async () => {
    const { box } = mockThread(thread([mine]));
    mockWrite('delete', `${BASE}/comment-mine`, {
      status: 409,
      code: 'comment_deleted',
      message: DELETED,
    });
    const { user } = renderThread();

    await user.click(within(await itemBy('Ana Lima')).getByRole('button', { name: 'Excluir' }));
    box.thread = thread([
      {
        ...mine,
        body: null,
        deletedAt: '2026-12-02T22:00:00.000Z',
        canEdit: false,
        canDelete: false,
      },
    ]);
    await user.click(
      within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Excluir' }),
    );

    expect(await inToasts().findByRole('alert')).toHaveTextContent(DELETED);
    expect(await screen.findByText('Mensagem apagada')).toBeVisible();
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  });

  it('refreshes even when the delete dialog is closed while sending', async () => {
    const gate = deferred();
    const { box } = mockThread(thread([mine]));
    mockWrite('delete', `${BASE}/comment-mine`, {
      status: 204,
      hold: gate.promise,
      onSuccess: () => {
        box.thread = thread([]);
      },
    });
    const { user } = renderThread();

    await user.click(within(await itemBy('Ana Lima')).getByRole('button', { name: 'Excluir' }));
    const dialog = screen.getByRole('alertdialog');
    await user.click(within(dialog).getByRole('button', { name: 'Excluir' }));
    await user.click(within(dialog).getByRole('button', { name: 'Cancelar' }));
    gate.release();

    expect(await screen.findByText('Nenhum comentário ainda.')).toBeVisible();
  });

  it('never erases text typed while a comment is being sent', async () => {
    const gate = deferred();
    mockThread(thread());
    const calls = mockWrite('post', BASE, { status: 201, body: mine, hold: gate.promise });
    const { user } = renderThread();

    const input = await screen.findByRole('textbox', { name: 'Escreva um comentário' });
    await user.type(input, 'primeiro');
    await user.click(screen.getByRole('button', { name: 'Enviar comentário' }));
    await screen.findByRole('button', { name: 'Enviando…' });
    await user.type(input, ' segundo');
    // Whatever the box took is still there, and nothing it holds is left unsent.
    expect(input).toHaveValue('primeiro');
    gate.release();

    await waitFor(() => expect(input).toHaveValue(''));
    expect(calls.map((call) => call.body)).toEqual([{ body: 'primeiro' }]);
    await user.type(input, 'segundo');
    expect(input).toHaveValue('segundo');
  });

  it('keeps the text editable again after a send held and then failed', async () => {
    const gate = deferred();
    mockThread(thread());
    mockWrite('post', BASE, { status: 500, code: 'internal_error', hold: gate.promise });
    const { user } = renderThread();

    const input = await screen.findByRole('textbox', { name: 'Escreva um comentário' });
    await user.type(input, 'primeiro');
    await user.click(screen.getByRole('button', { name: 'Enviar comentário' }));
    await screen.findByRole('button', { name: 'Enviando…' });
    gate.release();

    await inToasts().findByRole('alert');
    expect(input).toHaveValue('primeiro');
    await user.type(input, ' segundo');
    expect(input).toHaveValue('primeiro segundo');
  });

  it('never drops text typed while an edit is being saved', async () => {
    const gate = deferred();
    const { box } = mockThread(thread([mine]));
    const changed = { ...mine, body: 'primeiro', editedAt: '2026-12-02T22:00:00.000Z' };
    const calls = mockWrite('patch', `${BASE}/comment-mine`, {
      status: 200,
      body: changed,
      hold: gate.promise,
      onSuccess: () => {
        box.thread = thread([changed]);
      },
    });
    const { user } = renderThread();

    await user.click(within(await itemBy('Ana Lima')).getByRole('button', { name: 'Editar' }));
    const input = screen.getByRole('textbox', { name: 'Editar comentário' });
    await user.clear(input);
    await user.type(input, 'primeiro');
    await user.click(screen.getByRole('button', { name: 'Salvar' }));
    await screen.findByRole('button', { name: 'Salvando…' });
    await user.type(input, ' segundo');
    expect(input).toHaveValue('primeiro');
    gate.release();

    await waitFor(() =>
      expect(screen.queryByRole('textbox', { name: 'Editar comentário' })).not.toBeInTheDocument(),
    );
    expect(calls.map((call) => call.body)).toEqual([{ body: 'primeiro' }]);
  });

  it('keeps an edit editable again after a save held and then failed', async () => {
    const gate = deferred();
    mockThread(thread([mine]));
    mockWrite('patch', `${BASE}/comment-mine`, {
      status: 500,
      code: 'internal_error',
      hold: gate.promise,
    });
    const { user } = renderThread();

    await user.click(within(await itemBy('Ana Lima')).getByRole('button', { name: 'Editar' }));
    const input = screen.getByRole('textbox', { name: 'Editar comentário' });
    await user.clear(input);
    await user.type(input, 'primeiro');
    await user.click(screen.getByRole('button', { name: 'Salvar' }));
    await screen.findByRole('button', { name: 'Salvando…' });
    gate.release();

    await inToasts().findByRole('alert');
    expect(input).toHaveValue('primeiro');
    await user.type(input, ' segundo');
    expect(input).toHaveValue('primeiro segundo');
  });

  it('shows loading, then an error that can be tried again', async () => {
    let failing = true;
    server.use(
      http.get('*/api/assignments/:id/feedback/:athleteId/comments', () =>
        failing
          ? HttpResponse.json(errorBody('internal_error', 'x'), { status: 500 })
          : HttpResponse.json(thread([comment()])),
      ),
    );
    const { user } = renderThread();

    expect(screen.getByRole('status')).toHaveTextContent('Carregando…');
    expect(await screen.findByText('Não foi possível carregar os comentários.')).toBeVisible();
    failing = false;
    await user.click(screen.getByRole('button', { name: 'Tentar novamente' }));

    expect(await screen.findByText('Boa saída!')).toBeVisible();
  });
});
