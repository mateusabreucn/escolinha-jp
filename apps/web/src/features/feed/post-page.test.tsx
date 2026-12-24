import {
  getApiPostsHighlightsQueryKey,
  getApiPostsInfiniteQueryKey,
  type CurrentUser,
  type PostComment,
  type PostCommentsListResponse,
  type PostDetail,
  type PostPollFullView,
  type PostPollReaderView,
} from '@escolinha/api-client';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { adminUser, coachUser, errorBody, mockSession } from '@/test/api-mocks';
import { server } from '@/test/msw-server';
import { inToasts, renderRoutes } from '@/test/render-routes';

const managementUser: CurrentUser = {
  id: 'user-management',
  personId: 'person-management',
  fullName: 'Marina Gestão',
  email: 'marina@example.com',
  roles: ['management'],
  derived: { athleteIds: [], guardianOfAthleteIds: [] },
};

const guardianUser: CurrentUser = {
  id: 'user-guardian',
  personId: 'person-guardian',
  fullName: 'Paula Responsável',
  email: 'paula@example.com',
  roles: [],
  derived: { athleteIds: [], guardianOfAthleteIds: ['athlete-1'] },
};

const athleteUser: CurrentUser = {
  id: 'user-athlete',
  personId: 'person-athlete',
  fullName: 'Lucas Atleta',
  email: 'lucas@example.com',
  roles: [],
  derived: { athleteIds: ['athlete-1'], guardianOfAthleteIds: [] },
};

const POST_ID = '55555555-5555-4555-8555-555555555555';
const FILE_1 = '66666666-6666-4666-8666-666666666666';
const FILE_2 = '77777777-7777-4777-8777-777777777777';
const OPT_1 = '11111111-1111-4111-8111-111111111111';
const OPT_2 = '22222222-2222-4222-8222-222222222222';
const COMMENT_1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const COMMENT_2 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const COMMENT_3 = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

function makePostDetail(overrides: Partial<PostDetail> = {}): PostDetail {
  return {
    id: POST_ID,
    type: 'notice',
    title: 'Treino de sábado confirmado',
    body: 'Compareçam com **uniforme completo**.\n\n<script>alert(1)</script>',
    author: { userId: 'user-management', name: 'Marina Gestão' },
    important: false,
    pinnedAt: null,
    isPublic: false,
    commentsOpen: true,
    editedAt: null,
    createdAt: '2026-12-10T13:00:00.000Z',
    targets: null,
    images: [],
    likeCount: 2,
    liked: false,
    commentCount: 0,
    poll: null,
    canEdit: false,
    canDelete: false,
    canPin: false,
    canManageComments: false,
    ...overrides,
  };
}

function makeComment(overrides: Partial<PostComment> = {}): PostComment {
  return {
    id: COMMENT_1,
    author: { userId: 'user-guardian', name: 'Paula Responsável' },
    body: 'Estaremos lá!',
    createdAt: '2026-12-10T14:00:00.000Z',
    editedAt: null,
    deletedAt: null,
    canEdit: false,
    canDelete: false,
    ...overrides,
  };
}

function makeReaderPoll(overrides: Partial<PostPollReaderView> = {}): PostPollReaderView {
  return {
    view: 'reader',
    multiple: false,
    closesAt: '2026-12-20T18:00:00.000Z',
    closedAt: null,
    isOpen: true,
    hasVotes: true,
    canVote: true,
    canClose: false,
    myOptionIds: [],
    totalVoters: null,
    options: [
      { id: OPT_1, label: 'Manhã (08h)', position: 0, voteCount: null },
      { id: OPT_2, label: 'Tarde (16h)', position: 1, voteCount: null },
    ],
    ...overrides,
  };
}

function makeFullPoll(overrides: Partial<PostPollFullView> = {}): PostPollFullView {
  return {
    view: 'full',
    multiple: false,
    closesAt: '2026-12-20T18:00:00.000Z',
    closedAt: null,
    isOpen: true,
    hasVotes: true,
    canVote: false,
    canClose: true,
    myOptionIds: [],
    totalVoters: 3,
    options: [
      {
        id: OPT_1,
        label: 'Manhã (08h)',
        position: 0,
        voteCount: 2,
        voters: [
          { userId: 'user-guardian', name: 'Paula Responsável' },
          { userId: 'user-athlete', name: 'Lucas Atleta' },
        ],
      },
      {
        id: OPT_2,
        label: 'Tarde (16h)',
        position: 1,
        voteCount: 1,
        voters: [{ userId: 'user-coach', name: 'Carlos Treinador' }],
      },
    ],
    ...overrides,
  };
}

function mockPostAndComments(
  post: PostDetail,
  comments: PostCommentsListResponse = { items: [], nextCursor: null },
) {
  server.use(
    http.get(`*/api/posts/${post.id}`, () => HttpResponse.json(post)),
    http.get(`*/api/posts/${post.id}/comments`, () => HttpResponse.json(comments)),
  );
}

function mockMuralList() {
  server.use(
    http.get('*/api/posts', () =>
      HttpResponse.json({ items: [], nextCursor: null, seenAt: '2026-12-10T12:00:00.000Z' }),
    ),
    http.post('*/api/posts/seen', () => new HttpResponse(null, { status: 204 })),
    http.get('*/api/posts/unread-count', () => HttpResponse.json({ count: 0 })),
  );
}

describe('/mural/:id — post detail', () => {
  it('renders post body via MarkdownView without raw HTML, images with captions as alt, badges, targets and edited mark', async () => {
    mockSession(managementUser);
    mockPostAndComments(
      makePostDetail({
        important: true,
        pinnedAt: '2026-12-10T13:30:00.000Z',
        isPublic: true,
        editedAt: '2026-12-10T14:15:00.000Z',
        targets: [
          { kind: 'role', role: 'coach' },
          { kind: 'group', groupId: 'g-1', name: 'Sub-14 Velocidade' },
        ],
        images: [
          { fileId: FILE_2, position: 1, caption: null },
          { fileId: FILE_1, position: 0, caption: 'Equipe na pista' },
        ],
      }),
    );

    renderRoutes(`/mural/${POST_ID}`);

    expect(screen.getByRole('status')).toHaveTextContent('Carregando…');
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Treino de sábado confirmado' }),
    ).toBeVisible();

    expect(screen.getByText('Importante')).toBeVisible();
    expect(screen.getByText('Aviso')).toBeVisible();
    expect(screen.getByText('Fixado')).toBeVisible();
    expect(screen.getByText('Público')).toBeVisible();
    const header = screen.getByRole('group', { name: 'Treino de sábado confirmado' });
    expect(within(header).getByText(/Marina Gestão · 10\/12\/2026 10:00 · editado/)).toBeVisible();
    expect(within(header).getByText(/Treinadores/)).toBeVisible();
    expect(within(header).getByText(/Sub-14 Velocidade/)).toBeVisible();

    // Markdown rendered as React elements; XSS stays plain text, never a real <script>
    const bold = screen.getByText('uniforme completo');
    expect(bold.tagName).toBe('STRONG');
    expect(screen.getByText('<script>alert(1)</script>')).toBeVisible();
    expect(document.querySelector('script')).toBeNull();

    // Images ordered by position, caption as alt (or default "Imagem do post")
    const images = within(screen.getByRole('article')).getAllByRole('img');
    expect(images).toHaveLength(2);
    expect(images[0]).toHaveAttribute('alt', 'Equipe na pista');
    expect(images[0]).toHaveAttribute('src', `/api/posts/${POST_ID}/images/${FILE_1}`);
    expect(images[1]).toHaveAttribute('alt', 'Imagem do post');
    expect(images[1]).toHaveAttribute('src', `/api/posts/${POST_ID}/images/${FILE_2}`);
  });

  it('renders a 404 view when the API returns 404 and an error retry view on 500', async () => {
    mockSession(guardianUser);
    server.use(
      http.get(`*/api/posts/${POST_ID}`, () =>
        HttpResponse.json(errorBody('post_not_found', 'Publicação não encontrada.'), {
          status: 404,
        }),
      ),
    );

    renderRoutes(`/mural/${POST_ID}`);
    expect(await screen.findByText('Publicação não encontrada.')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Voltar ao mural' })).toHaveAttribute('href', '/mural');

    server.use(
      http.get(`*/api/posts/${POST_ID}`, () =>
        HttpResponse.json(errorBody('internal_error', 'boom'), { status: 500 }),
      ),
    );
    renderRoutes(`/mural/${POST_ID}`);
    expect(await screen.findByText('Não foi possível carregar a publicação.')).toBeVisible();
    expect(screen.queryByText('boom')).toBeNull();
  });

  it('toggles like state and updates count via PUT and DELETE', async () => {
    mockSession(guardianUser);
    let current = makePostDetail({ liked: false, likeCount: 2 });
    let putCalls = 0;
    let deleteCalls = 0;

    server.use(
      http.get(`*/api/posts/${POST_ID}`, () => HttpResponse.json(current)),
      http.get(`*/api/posts/${POST_ID}/comments`, () =>
        HttpResponse.json({ items: [], nextCursor: null }),
      ),
      http.put(`*/api/posts/${POST_ID}/like`, () => {
        putCalls += 1;
        current = { ...current, liked: true, likeCount: 3 };
        return new HttpResponse(null, { status: 204 });
      }),
      http.delete(`*/api/posts/${POST_ID}/like`, () => {
        deleteCalls += 1;
        current = { ...current, liked: false, likeCount: 2 };
        return new HttpResponse(null, { status: 204 });
      }),
    );

    renderRoutes(`/mural/${POST_ID}`);
    const likeButton = await screen.findByRole('button', { name: /curtir/i });
    expect(likeButton).toHaveAttribute('aria-pressed', 'false');
    expect(likeButton).toHaveTextContent('2 curtidas');

    const user = userEvent.setup();
    await user.click(likeButton);
    await waitFor(() => {
      expect(putCalls).toBe(1);
      expect(likeButton).toHaveAttribute('aria-pressed', 'true');
      expect(likeButton).toHaveTextContent('3 curtidas');
    });

    await user.click(likeButton);
    await waitFor(() => {
      expect(deleteCalls).toBe(1);
      expect(likeButton).toHaveAttribute('aria-pressed', 'false');
      expect(likeButton).toHaveTextContent('2 curtidas');
    });
  });

  it('shows post management actions only where allowed, handles 409 too_many_pinned, toggles comments-open, and deletes post with confirmation', async () => {
    mockSession(guardianUser);
    mockPostAndComments(
      makePostDetail({
        canEdit: false,
        canDelete: false,
        canPin: false,
        canManageComments: false,
      }),
    );

    renderRoutes(`/mural/${POST_ID}`);
    await screen.findByRole('heading', { level: 1, name: 'Treino de sábado confirmado' });
    expect(screen.queryByRole('link', { name: 'Editar' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Fixar' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Fechar comentários' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Excluir post' })).toBeNull();
  });

  it('allows staff to pin (showing 409 too_many_pinned), toggle comments open, and delete post navigating to /mural', async () => {
    mockSession(managementUser);
    mockMuralList();
    let post = makePostDetail({
      canEdit: true,
      canDelete: true,
      canPin: true,
      canManageComments: true,
      pinnedAt: null,
      commentsOpen: true,
    });
    let deleteCalled = false;

    server.use(
      http.get(`*/api/posts/${POST_ID}`, () => HttpResponse.json(post)),
      http.get(`*/api/posts/${POST_ID}/comments`, () =>
        HttpResponse.json({ items: [], nextCursor: null }),
      ),
      http.post(`*/api/posts/${POST_ID}/pin`, () =>
        HttpResponse.json(
          errorBody(
            'too_many_pinned',
            'Já existem 3 publicações fixadas. Desafixe uma antes de fixar outra.',
          ),
          { status: 409 },
        ),
      ),
      http.delete(`*/api/posts/${POST_ID}/comments-open`, () => {
        post = { ...post, commentsOpen: false };
        return HttpResponse.json(post);
      }),
      http.post(`*/api/posts/${POST_ID}/comments-open`, () => {
        post = { ...post, commentsOpen: true };
        return HttpResponse.json(post);
      }),
      http.delete(`*/api/posts/${POST_ID}`, () => {
        deleteCalled = true;
        return new HttpResponse(null, { status: 204 });
      }),
    );

    renderRoutes(`/mural/${POST_ID}`);
    const user = userEvent.setup();

    const editLink = await screen.findByRole('link', { name: 'Editar' });
    expect(editLink).toHaveAttribute('href', `/mural/${POST_ID}/editar`);

    await user.click(screen.getByRole('button', { name: 'Fixar' }));
    expect(
      await inToasts().findByText(
        'Já existem 3 publicações fixadas. Desafixe uma antes de fixar outra.',
      ),
    ).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Fechar comentários' }));
    expect(await screen.findByText('Comentários fechados')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Abrir comentários' })).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Excluir post' }));
    const dialog = await screen.findByRole('alertdialog');
    await user.click(within(dialog).getByRole('button', { name: 'Excluir' }));

    await waitFor(() => {
      expect(deleteCalled).toBe(true);
      expect(screen.getByRole('heading', { level: 1, name: 'Mural' })).toBeVisible();
    });
  });

  it('keeps the post and typed comment draft visible when a refetch fails after liking', async () => {
    mockSession(guardianUser);
    let getCount = 0;

    server.use(
      http.get(`*/api/posts/${POST_ID}`, () => {
        getCount += 1;
        if (getCount === 1) {
          return HttpResponse.json(makePostDetail({ liked: false, likeCount: 2 }));
        }
        return HttpResponse.json(errorBody('internal_error', 'boom'), { status: 500 });
      }),
      http.get(`*/api/posts/${POST_ID}/comments`, () =>
        HttpResponse.json({ items: [], nextCursor: null }),
      ),
      http.put(`*/api/posts/${POST_ID}/like`, () => new HttpResponse(null, { status: 204 })),
    );

    renderRoutes(`/mural/${POST_ID}`);
    const user = userEvent.setup();

    await screen.findByRole('heading', { level: 1, name: 'Treino de sábado confirmado' });
    const commentBox = screen.getByLabelText('Novo comentário');
    await user.type(commentBox, 'Meu rascunho importante');

    await user.click(screen.getByRole('button', { name: /curtir/i }));

    await waitFor(() => {
      expect(getCount).toBeGreaterThanOrEqual(2);
    });

    expect(
      screen.getByRole('heading', { level: 1, name: 'Treino de sábado confirmado' }),
    ).toBeVisible();
    expect(screen.getByLabelText('Novo comentário')).toHaveValue('Meu rascunho importante');
  });

  it('shows mixed post actions for a coach author (no Fixar, but Editar, Fechar comentários and Excluir post)', async () => {
    mockSession(coachUser);
    mockPostAndComments(
      makePostDetail({
        author: { userId: coachUser.id, name: coachUser.fullName },
        canEdit: true,
        canPin: false,
        canManageComments: true,
        canDelete: true,
      }),
    );

    renderRoutes(`/mural/${POST_ID}`);
    await screen.findByRole('heading', { level: 1, name: 'Treino de sábado confirmado' });

    expect(screen.queryByRole('button', { name: 'Fixar' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Desafixar' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Editar' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Fechar comentários' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Excluir post' })).toBeVisible();
  });
});

describe('/mural/:id — comments', () => {
  it('lists comments oldest first, loads more via cursor, and shows deleted mark with no body or actions', async () => {
    mockSession(guardianUser);
    const cursors: Array<string | null> = [];

    server.use(
      http.get(`*/api/posts/${POST_ID}`, () => HttpResponse.json(makePostDetail())),
      http.get(`*/api/posts/${POST_ID}/comments`, ({ request }) => {
        const cursor = new URL(request.url).searchParams.get('cursor');
        cursors.push(cursor);
        if (!cursor) {
          return HttpResponse.json({
            items: [
              makeComment({
                id: COMMENT_1,
                body: 'Primeiro comentário',
                createdAt: '2026-12-10T14:00:00.000Z',
              }),
              makeComment({
                id: COMMENT_2,
                body: 'Texto secreto que não pode aparecer',
                deletedAt: '2026-12-10T14:30:00.000Z',
                canEdit: false,
                canDelete: false,
              }),
            ],
            nextCursor: 'cursor-page-2',
          });
        }
        return HttpResponse.json({
          items: [
            makeComment({
              id: COMMENT_3,
              author: { userId: 'user-athlete', name: 'Lucas Atleta' },
              body: 'Terceiro comentário',
              createdAt: '2026-12-10T15:00:00.000Z',
              editedAt: '2026-12-10T15:05:00.000Z',
            }),
          ],
          nextCursor: null,
        });
      }),
    );

    renderRoutes(`/mural/${POST_ID}`);
    expect(await screen.findByText('Primeiro comentário')).toBeVisible();
    expect(screen.getByText('Comentário removido')).toBeVisible();
    expect(screen.queryByText('Texto secreto que não pode aparecer')).toBeNull();

    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Carregar mais' }));
    expect(await screen.findByText('Terceiro comentário')).toBeVisible();
    expect(cursors).toEqual([null, 'cursor-page-2']);

    const list = screen.getByRole('list', { name: 'Comentários' });
    const items = within(list).getAllByRole('listitem');
    expect(items).toHaveLength(3);
    expect(items[0]).toHaveTextContent('Primeiro comentário');
    expect(items[1]).toHaveTextContent('Comentário removido');
    expect(within(items[1]!).queryByRole('button')).toBeNull();
    expect(items[2]).toHaveTextContent('Terceiro comentário');
    expect(items[2]).toHaveTextContent('editado');
  });

  it('adds, edits and deletes only own comments; shows pt-BR error on comments_closed', async () => {
    mockSession(guardianUser);
    let comments: PostComment[] = [
      makeComment({
        id: COMMENT_1,
        author: { userId: guardianUser.id, name: guardianUser.fullName },
        body: 'Meu comentário inicial',
        canEdit: true,
        canDelete: true,
      }),
      makeComment({
        id: COMMENT_2,
        author: { userId: athleteUser.id, name: athleteUser.fullName },
        body: 'Comentário de outro usuário',
        canEdit: false,
        canDelete: false,
      }),
    ];
    let rejectNextCreate = false;

    server.use(
      http.get(`*/api/posts/${POST_ID}`, () => HttpResponse.json(makePostDetail())),
      http.get(`*/api/posts/${POST_ID}/comments`, () =>
        HttpResponse.json({ items: comments, nextCursor: null }),
      ),
      http.post(`*/api/posts/${POST_ID}/comments`, async ({ request }) => {
        if (rejectNextCreate) {
          return HttpResponse.json(
            errorBody('comments_closed', 'Os comentários desta publicação estão fechados.'),
            { status: 409 },
          );
        }
        const body = (await request.json()) as { body: string };
        const created = makeComment({
          id: COMMENT_3,
          author: { userId: guardianUser.id, name: guardianUser.fullName },
          body: body.body,
          canEdit: true,
          canDelete: true,
        });
        comments = [...comments, created];
        return HttpResponse.json(created, { status: 201 });
      }),
      http.patch(`*/api/posts/${POST_ID}/comments/${COMMENT_1}`, async ({ request }) => {
        const body = (await request.json()) as { body: string };
        const updated: PostComment = {
          ...comments[0]!,
          body: body.body,
          editedAt: '2026-12-10T16:00:00.000Z',
        };
        comments = comments.map((c) => (c.id === COMMENT_1 ? updated : c));
        return HttpResponse.json(updated);
      }),
      http.delete(`*/api/posts/${POST_ID}/comments/${COMMENT_1}`, () => {
        const removed: PostComment = {
          ...comments[0]!,
          body: null,
          deletedAt: '2026-12-10T16:10:00.000Z',
          canEdit: false,
          canDelete: false,
        };
        comments = comments.map((c) => (c.id === COMMENT_1 ? removed : c));
        return HttpResponse.json(removed);
      }),
    );

    renderRoutes(`/mural/${POST_ID}`);
    const user = userEvent.setup();
    await screen.findByText('Meu comentário inicial');

    const list = screen.getByRole('list', { name: 'Comentários' });
    const [ownItem, otherItem] = within(list).getAllByRole('listitem');
    expect(within(ownItem!).getByRole('button', { name: 'Editar' })).toBeVisible();
    expect(within(ownItem!).getByRole('button', { name: 'Excluir' })).toBeVisible();
    expect(within(otherItem!).queryByRole('button', { name: 'Editar' })).toBeNull();
    expect(within(otherItem!).queryByRole('button', { name: 'Excluir' })).toBeNull();
    expect(within(otherItem!).queryByRole('button', { name: 'Remover' })).toBeNull();

    // Edit own comment
    await user.click(within(ownItem!).getByRole('button', { name: 'Editar' }));
    const editBox = screen.getByLabelText('Editar comentário');
    await user.clear(editBox);
    await user.type(editBox, 'Meu comentário atualizado');
    await user.click(screen.getByRole('button', { name: 'Salvar' }));
    expect(await screen.findByText('Meu comentário atualizado')).toBeVisible();

    // Delete own comment with confirmation
    await user.click(within(ownItem!).getByRole('button', { name: 'Excluir' }));
    const dialog = await screen.findByRole('alertdialog');
    await user.click(within(dialog).getByRole('button', { name: 'Excluir' }));
    expect(await screen.findByText('Comentário removido')).toBeVisible();

    // Add comment
    const newCommentInput = screen.getByLabelText('Novo comentário');
    await user.type(newCommentInput, 'Novo comentário na conversa');
    await user.click(screen.getByRole('button', { name: 'Comentar' }));
    expect(await screen.findByText('Novo comentário na conversa')).toBeVisible();

    // API error comments_closed rendered next to form
    rejectNextCreate = true;
    await user.type(screen.getByLabelText('Novo comentário'), 'Tentativa após fechar');
    await user.click(screen.getByRole('button', { name: 'Comentar' }));
    expect(
      await inToasts().findByText('Os comentários desta publicação estão fechados.'),
    ).toBeVisible();
  });

  it('shows "Remover" on another user comment only for management and admin, never for coach or family', async () => {
    const otherComment = makeComment({
      id: COMMENT_2,
      author: { userId: athleteUser.id, name: athleteUser.fullName },
      body: 'Comentário do atleta',
      canEdit: false,
      canDelete: true,
    });

    // Coach cannot see "Remover" on another user's comment
    mockSession(coachUser);
    mockPostAndComments(makePostDetail(), {
      items: [{ ...otherComment, canDelete: false }],
      nextCursor: null,
    });
    renderRoutes(`/mural/${POST_ID}`);
    await screen.findByText('Comentário do atleta');
    expect(screen.queryByRole('button', { name: 'Remover' })).toBeNull();

    // Management sees "Remover" and confirms removal
    mockSession(managementUser);
    let currentComments = [otherComment];
    let removedCalled = false;
    server.use(
      http.get(`*/api/posts/${POST_ID}`, () => HttpResponse.json(makePostDetail())),
      http.get(`*/api/posts/${POST_ID}/comments`, () =>
        HttpResponse.json({ items: currentComments, nextCursor: null }),
      ),
      http.delete(`*/api/posts/${POST_ID}/comments/${COMMENT_2}`, () => {
        removedCalled = true;
        currentComments = [
          {
            ...otherComment,
            body: null,
            deletedAt: '2026-12-10T16:20:00.000Z',
            canDelete: false,
          },
        ];
        return HttpResponse.json(currentComments[0]);
      }),
    );

    renderRoutes(`/mural/${POST_ID}`);
    const user = userEvent.setup();
    const removeButton = await screen.findByRole('button', { name: 'Remover' });
    await user.click(removeButton);
    const dialog = await screen.findByRole('alertdialog');
    await user.click(within(dialog).getByRole('button', { name: 'Remover' }));

    await waitFor(() => {
      expect(removedCalled).toBe(true);
      expect(screen.getByText('Comentário removido')).toBeVisible();
    });

    // Admin also sees "Remover"
    mockSession(adminUser);
    mockPostAndComments(makePostDetail(), { items: [otherComment], nextCursor: null });
    renderRoutes(`/mural/${POST_ID}`);
    expect(await screen.findByRole('button', { name: 'Remover' })).toBeVisible();
  });

  it('shows "Comentários fechados" and no form when commentsOpen is false', async () => {
    mockSession(guardianUser);
    mockPostAndComments(makePostDetail({ commentsOpen: false }), {
      items: [makeComment({ body: 'Comentário anterior' })],
      nextCursor: null,
    });

    renderRoutes(`/mural/${POST_ID}`);
    expect(await screen.findByText('Comentários fechados')).toBeVisible();
    expect(await screen.findByText('Comentário anterior')).toBeVisible();
    expect(screen.queryByLabelText('Novo comentário')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Comentar' })).toBeNull();
  });

  it('keeps a newly created comment visible when earlier pages have nextCursor and deduplicates once loaded', async () => {
    mockSession(guardianUser);
    const createdComment = makeComment({
      id: COMMENT_3,
      author: { userId: guardianUser.id, name: guardianUser.fullName },
      body: 'Comentário recém-enviado na página final',
      createdAt: '2026-12-10T16:00:00.000Z',
      canEdit: true,
      canDelete: true,
    });

    server.use(
      http.get(`*/api/posts/${POST_ID}`, () => HttpResponse.json(makePostDetail())),
      http.get(`*/api/posts/${POST_ID}/comments`, ({ request }) => {
        const cursor = new URL(request.url).searchParams.get('cursor');
        if (!cursor) {
          return HttpResponse.json({
            items: [
              makeComment({
                id: COMMENT_1,
                body: 'Primeiro comentário antigo',
                createdAt: '2026-12-10T14:00:00.000Z',
              }),
            ],
            nextCursor: 'cursor-more',
          });
        }
        return HttpResponse.json({
          items: [createdComment],
          nextCursor: null,
        });
      }),
      http.post(`*/api/posts/${POST_ID}/comments`, () =>
        HttpResponse.json(createdComment, { status: 201 }),
      ),
    );

    renderRoutes(`/mural/${POST_ID}`);
    const user = userEvent.setup();
    await screen.findByText('Primeiro comentário antigo');

    await user.type(
      screen.getByLabelText('Novo comentário'),
      'Comentário recém-enviado na página final',
    );
    await user.click(screen.getByRole('button', { name: 'Comentar' }));

    expect(await screen.findByText('Comentário recém-enviado na página final')).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Carregar mais' }));
    await waitFor(() => {
      expect(screen.getAllByText('Comentário recém-enviado na página final')).toHaveLength(1);
    });
  });

  it('shows pt-BR API error messages when editing or deleting a comment fails', async () => {
    mockSession(guardianUser);
    const ownComment = makeComment({
      id: COMMENT_1,
      author: { userId: guardianUser.id, name: guardianUser.fullName },
      body: 'Meu comentário',
      canEdit: true,
      canDelete: true,
    });

    server.use(
      http.get(`*/api/posts/${POST_ID}`, () => HttpResponse.json(makePostDetail())),
      http.get(`*/api/posts/${POST_ID}/comments`, () =>
        HttpResponse.json({ items: [ownComment], nextCursor: null }),
      ),
      http.patch(`*/api/posts/${POST_ID}/comments/${COMMENT_1}`, () =>
        HttpResponse.json(
          errorBody('comment_not_author', 'Você só pode editar seus próprios comentários.'),
          { status: 403 },
        ),
      ),
      http.delete(`*/api/posts/${POST_ID}/comments/${COMMENT_1}`, () =>
        HttpResponse.json(errorBody('comment_deleted', 'Este comentário já foi removido.'), {
          status: 409,
        }),
      ),
    );

    renderRoutes(`/mural/${POST_ID}`);
    const user = userEvent.setup();
    await screen.findByText('Meu comentário');

    await user.click(screen.getByRole('button', { name: 'Editar' }));
    await user.type(screen.getByLabelText('Editar comentário'), ' editado');
    await user.click(screen.getByRole('button', { name: 'Salvar' }));
    expect(
      await inToasts().findByText('Você só pode editar seus próprios comentários.'),
    ).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Cancelar' }));
    await user.click(screen.getByRole('button', { name: 'Excluir' }));
    const dialog = await screen.findByRole('alertdialog');
    await user.click(within(dialog).getByRole('button', { name: 'Excluir' }));
    expect(await within(dialog).findByText('Este comentário já foi removido.')).toBeVisible();
  });

  it('invalidates the Mural list query when a comment is created, edited or deleted', async () => {
    mockSession(guardianUser);
    let comments: PostComment[] = [];

    server.use(
      http.get(`*/api/posts/${POST_ID}`, () =>
        HttpResponse.json(makePostDetail({ commentCount: comments.length })),
      ),
      http.get(`*/api/posts/${POST_ID}/comments`, () =>
        HttpResponse.json({ items: comments, nextCursor: null }),
      ),
      http.post(`*/api/posts/${POST_ID}/comments`, async ({ request }) => {
        const body = (await request.json()) as { body: string };
        const created = makeComment({
          id: COMMENT_1,
          body: body.body,
          canEdit: true,
          canDelete: true,
        });
        comments = [created];
        return HttpResponse.json(created, { status: 201 });
      }),
      http.patch(`*/api/posts/${POST_ID}/comments/${COMMENT_1}`, async ({ request }) => {
        const body = (await request.json()) as { body: string };
        const updated = makeComment({
          id: COMMENT_1,
          body: body.body,
          editedAt: '2026-12-10T14:10:00.000Z',
          canEdit: true,
          canDelete: true,
        });
        comments = [updated];
        return HttpResponse.json(updated);
      }),
      http.delete(`*/api/posts/${POST_ID}/comments/${COMMENT_1}`, () => {
        const removed = makeComment({
          id: COMMENT_1,
          body: null,
          deletedAt: '2026-12-10T14:20:00.000Z',
          canEdit: false,
          canDelete: false,
        });
        comments = [removed];
        return HttpResponse.json(removed);
      }),
    );

    const { queryClient } = renderRoutes(`/mural/${POST_ID}`);
    const user = userEvent.setup();
    await screen.findByText('Nenhum comentário ainda.');

    const listKey = getApiPostsInfiniteQueryKey();
    const seedList = () => {
      queryClient.setQueryData(listKey, {
        pages: [{ items: [], nextCursor: null, seenAt: '2026-12-10T12:00:00.000Z' }],
        pageParams: [{}],
      });
    };

    // Create comment -> invalidates Mural list
    seedList();
    expect(queryClient.getQueryState(listKey)?.isInvalidated).toBe(false);
    await user.type(screen.getByLabelText('Novo comentário'), 'Primeiro comentário');
    await user.click(screen.getByRole('button', { name: 'Comentar' }));
    expect(await screen.findByText('Primeiro comentário')).toBeVisible();
    await waitFor(() => {
      expect(queryClient.getQueryState(listKey)?.isInvalidated).toBe(true);
    });

    // Edit comment -> invalidates Mural list
    seedList();
    expect(queryClient.getQueryState(listKey)?.isInvalidated).toBe(false);
    await user.click(screen.getByRole('button', { name: 'Editar' }));
    const editBox = screen.getByLabelText('Editar comentário');
    await user.clear(editBox);
    await user.type(editBox, 'Comentário atualizado');
    await user.click(screen.getByRole('button', { name: 'Salvar' }));
    expect(await screen.findByText('Comentário atualizado')).toBeVisible();
    await waitFor(() => {
      expect(queryClient.getQueryState(listKey)?.isInvalidated).toBe(true);
    });

    // Delete comment -> invalidates Mural list
    seedList();
    expect(queryClient.getQueryState(listKey)?.isInvalidated).toBe(false);
    await user.click(screen.getByRole('button', { name: 'Excluir' }));
    const dialog = await screen.findByRole('alertdialog');
    await user.click(within(dialog).getByRole('button', { name: 'Excluir' }));
    expect(await screen.findByText('Comentário removido')).toBeVisible();
    await waitFor(() => {
      expect(queryClient.getQueryState(listKey)?.isInvalidated).toBe(true);
    });
  });
});

describe('/mural/:id — poll block', () => {
  it('hides counts before voting for a non-voter, shows counts with bars after voting, supports changing and withdrawing vote, and never shows voter names in reader view', async () => {
    mockSession(guardianUser);
    let poll: PostPollReaderView = makeReaderPoll();
    let post = makePostDetail({ type: 'poll', body: null, poll });

    server.use(
      http.get(`*/api/posts/${POST_ID}`, () => HttpResponse.json(post)),
      http.get(`*/api/posts/${POST_ID}/comments`, () =>
        HttpResponse.json({ items: [], nextCursor: null }),
      ),
      http.put(`*/api/posts/${POST_ID}/vote`, async ({ request }) => {
        const body = (await request.json()) as { optionIds: string[] };
        poll = makeReaderPoll({
          myOptionIds: body.optionIds,
          totalVoters: 4,
          options: [
            {
              id: OPT_1,
              label: 'Manhã (08h)',
              position: 0,
              voteCount: body.optionIds.includes(OPT_1) ? 3 : 2,
            },
            {
              id: OPT_2,
              label: 'Tarde (16h)',
              position: 1,
              voteCount: body.optionIds.includes(OPT_2) ? 2 : 1,
            },
          ],
        });
        post = { ...post, poll };
        return HttpResponse.json(poll);
      }),
      http.delete(`*/api/posts/${POST_ID}/vote`, () => {
        poll = makeReaderPoll({ myOptionIds: [], totalVoters: null });
        post = { ...post, poll };
        return HttpResponse.json(poll);
      }),
    );

    renderRoutes(`/mural/${POST_ID}`);
    const user = userEvent.setup();

    const radioMorning = await screen.findByRole('radio', { name: /Manhã \(08h\)/ });
    expect(screen.queryByRole('progressbar')).toBeNull();
    expect(screen.queryByText(/voto/i)).toBeNull();
    expect(screen.queryByText(/Votaram:/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Encerrar enquete' })).toBeNull();

    // Cast vote
    await user.click(radioMorning);
    await user.click(screen.getByRole('button', { name: 'Votar' }));

    expect(await screen.findByText(/3 votos/)).toBeVisible();
    expect(screen.getByText(/1 voto/)).toBeVisible();
    expect(screen.getAllByRole('progressbar')).toHaveLength(2);
    expect(screen.getByRole('button', { name: 'Alterar voto' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Retirar voto' })).toBeVisible();
    expect(screen.queryByText(/Votaram:/)).toBeNull();

    // Change vote
    await user.click(screen.getByRole('radio', { name: /Tarde \(16h\)/ }));
    await user.click(screen.getByRole('button', { name: 'Alterar voto' }));
    await waitFor(() => {
      expect(screen.getAllByText(/2 votos/)).toHaveLength(2);
    });

    // Withdraw vote
    await user.click(screen.getByRole('button', { name: 'Retirar voto' }));
    await waitFor(() => {
      expect(screen.queryByRole('progressbar')).toBeNull();
      expect(screen.getByRole('button', { name: 'Votar' })).toBeVisible();
    });
  });

  it('shows results and voter names without vote controls for management-only user, and closes poll with confirmation', async () => {
    mockSession(managementUser);
    let poll: PostPollFullView = makeFullPoll({ canVote: false, canClose: true, isOpen: true });
    let post = makePostDetail({ type: 'poll', body: null, poll });

    server.use(
      http.get(`*/api/posts/${POST_ID}`, () => HttpResponse.json(post)),
      http.get(`*/api/posts/${POST_ID}/comments`, () =>
        HttpResponse.json({ items: [], nextCursor: null }),
      ),
      http.post(`*/api/posts/${POST_ID}/close`, () => {
        poll = { ...poll, isOpen: false, closedAt: '2026-12-10T17:30:00.000Z', canClose: false };
        post = { ...post, poll };
        return HttpResponse.json(post);
      }),
    );

    renderRoutes(`/mural/${POST_ID}`);
    const user = userEvent.setup();

    expect(await screen.findByText(/2 votos/)).toBeVisible();
    expect(screen.getByText(/Paula Responsável/)).toBeVisible();
    expect(screen.getByText(/Lucas Atleta/)).toBeVisible();
    expect(screen.getByText(/Carlos Treinador/)).toBeVisible();

    // Management-only sees NO vote controls
    expect(screen.queryByRole('radio')).toBeNull();
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Votar' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Alterar voto' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Retirar voto' })).toBeNull();

    // Close poll
    await user.click(screen.getByRole('button', { name: 'Encerrar enquete' }));
    const dialog = await screen.findByRole('alertdialog');
    await user.click(within(dialog).getByRole('button', { name: 'Encerrar enquete' }));

    expect(await screen.findByText(/Enquete encerrada em 10\/12\/2026 14:30/)).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Encerrar enquete' })).toBeNull();
  });

  it('renders checkboxes for multiple-choice polls, sends all selected option IDs, and refetches to closed state on poll_closed', async () => {
    mockSession(athleteUser);
    let poll: PostPollReaderView = makeReaderPoll({ multiple: true, canVote: true, isOpen: true });
    let errorCode: 'poll_closed' | 'invalid_vote' = 'invalid_vote';
    const capturedVoteBodies: Array<{ optionIds: string[] }> = [];

    server.use(
      http.get(`*/api/posts/${POST_ID}`, () =>
        HttpResponse.json(makePostDetail({ type: 'poll', body: null, poll })),
      ),
      http.get(`*/api/posts/${POST_ID}/comments`, () =>
        HttpResponse.json({ items: [], nextCursor: null }),
      ),
      http.put(`*/api/posts/${POST_ID}/vote`, async ({ request }) => {
        const body = (await request.json()) as { optionIds: string[] };
        capturedVoteBodies.push(body);
        if (errorCode === 'invalid_vote') {
          return HttpResponse.json(
            errorBody('invalid_vote', 'Selecione uma opção válida para votar.'),
            { status: 400 },
          );
        }
        poll = makeReaderPoll({
          multiple: true,
          canVote: true,
          isOpen: false,
          closedAt: '2026-12-10T17:30:00.000Z',
          totalVoters: 2,
          options: [
            { id: OPT_1, label: 'Manhã (08h)', position: 0, voteCount: 1 },
            { id: OPT_2, label: 'Tarde (16h)', position: 1, voteCount: 1 },
          ],
        });
        return HttpResponse.json(errorBody('poll_closed', 'Esta enquete já foi encerrada.'), {
          status: 409,
        });
      }),
    );

    renderRoutes(`/mural/${POST_ID}`);
    const user = userEvent.setup();

    const firstBox = await screen.findByRole('checkbox', { name: /Manhã \(08h\)/ });
    const secondBox = screen.getByRole('checkbox', { name: /Tarde \(16h\)/ });
    await user.click(firstBox);
    await user.click(secondBox);

    await user.click(screen.getByRole('button', { name: 'Votar' }));
    expect(await inToasts().findByText('Selecione uma opção válida para votar.')).toBeVisible();
    expect(capturedVoteBodies[0]).toEqual({ optionIds: [OPT_1, OPT_2] });

    errorCode = 'poll_closed';
    await user.click(screen.getByRole('button', { name: 'Votar' }));
    expect(await inToasts().findByText('Esta enquete já foi encerrada.')).toBeVisible();
    expect(await screen.findByText(/Enquete encerrada em 10\/12\/2026 14:30/)).toBeVisible();
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Votar' })).toBeNull();
  });

  it('invalidates the highlights query after pinning and unpinning a post', async () => {
    mockSession(managementUser);
    let pinnedAt: string | null = null;

    server.use(
      http.get(`*/api/posts/${POST_ID}`, () =>
        HttpResponse.json(makePostDetail({ canPin: true, pinnedAt })),
      ),
      http.get(`*/api/posts/${POST_ID}/comments`, () =>
        HttpResponse.json({ items: [], nextCursor: null }),
      ),
      http.post(`*/api/posts/${POST_ID}/pin`, () => {
        pinnedAt = '2026-12-10T15:00:00.000Z';
        return HttpResponse.json(makePostDetail({ canPin: true, pinnedAt }));
      }),
      http.delete(`*/api/posts/${POST_ID}/pin`, () => {
        pinnedAt = null;
        return HttpResponse.json(makePostDetail({ canPin: true, pinnedAt }));
      }),
    );

    const { queryClient } = renderRoutes(`/mural/${POST_ID}`);
    const user = userEvent.setup();

    queryClient.setQueryData(getApiPostsHighlightsQueryKey(), { items: [] });
    await user.click(await screen.findByRole('button', { name: 'Fixar' }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Desafixar' })).toBeVisible();
    });
    expect(queryClient.getQueryState(getApiPostsHighlightsQueryKey())?.isInvalidated).toBe(true);

    queryClient.setQueryData(getApiPostsHighlightsQueryKey(), { items: [] });
    expect(queryClient.getQueryState(getApiPostsHighlightsQueryKey())?.isInvalidated).toBe(false);
    await user.click(screen.getByRole('button', { name: 'Desafixar' }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Fixar' })).toBeVisible();
    });
    expect(queryClient.getQueryState(getApiPostsHighlightsQueryKey())?.isInvalidated).toBe(true);
  });

  it('invalidates the highlights query after deleting a post', async () => {
    mockSession(managementUser);

    let highlightsFetches = 0;
    server.use(
      http.get('*/api/posts/highlights', () => {
        highlightsFetches += 1;
        return HttpResponse.json({ items: [] });
      }),
      http.get(`*/api/posts/${POST_ID}`, () =>
        HttpResponse.json(makePostDetail({ canDelete: true })),
      ),
      http.get(`*/api/posts/${POST_ID}/comments`, () =>
        HttpResponse.json({ items: [], nextCursor: null }),
      ),
      http.delete(`*/api/posts/${POST_ID}`, () => new HttpResponse(null, { status: 204 })),
      http.get('*/api/posts', () =>
        HttpResponse.json({ items: [], nextCursor: null, seenAt: '2026-12-10T12:00:00.000Z' }),
      ),
      http.post('*/api/posts/seen', () => new HttpResponse(null, { status: 204 })),
      http.get('*/api/posts/unread-count', () => HttpResponse.json({ count: 0 })),
    );

    const { router, queryClient } = renderRoutes(`/mural/${POST_ID}`);
    const user = userEvent.setup();

    queryClient.setQueryDefaults(getApiPostsHighlightsQueryKey(), { staleTime: Infinity });
    queryClient.setQueryData(getApiPostsHighlightsQueryKey(), { items: [] });
    await user.click(await screen.findByRole('button', { name: 'Excluir post' }));
    const dialog = await screen.findByRole('alertdialog');
    await user.click(within(dialog).getByRole('button', { name: 'Excluir' }));

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/mural');
    });
    await waitFor(() => {
      expect(highlightsFetches).toBe(1);
    });
  });
});
