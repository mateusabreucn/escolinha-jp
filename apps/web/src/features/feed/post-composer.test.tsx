import {
  getApiPostsHighlightsQueryKey,
  type CurrentUser,
  type PostDetail,
  type PostImageItem,
  type PostTargetsResponse,
} from '@escolinha/api-client';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { coachUser, errorBody, mockSession } from '@/test/api-mocks';
import { server } from '@/test/msw-server';
import { useNativeMultipart } from '@/test/native-multipart';
import { renderRoutes } from '@/test/render-routes';

useNativeMultipart();

const managementUser: CurrentUser = {
  id: 'user-management',
  personId: 'person-management',
  fullName: 'Marina Gestão',
  email: 'marina@example.com',
  roles: ['management'],
  derived: { athleteIds: [], guardianOfAthleteIds: [] },
};

const athleteUser: CurrentUser = {
  id: 'user-athlete',
  personId: 'person-athlete',
  fullName: 'Lucas Atleta',
  email: 'lucas@example.com',
  roles: [],
  derived: { athleteIds: ['athlete-1'], guardianOfAthleteIds: [] },
};

const guardianUser: CurrentUser = {
  id: 'user-guardian',
  personId: 'person-guardian',
  fullName: 'Paula Responsável',
  email: 'paula@example.com',
  roles: [],
  derived: { athleteIds: [], guardianOfAthleteIds: ['athlete-1'] },
};

const GROUP_1 = '11111111-1111-4111-8111-111111111111';
const GROUP_2 = '22222222-2222-4222-8222-222222222222';
const ATHLETE_1 = '33333333-3333-4333-8333-333333333333';
const ATHLETE_2 = '44444444-4444-4444-8444-444444444444';
const POST_ID = '55555555-5555-4555-8555-555555555555';
const FILE_1 = '66666666-6666-4666-8666-666666666666';

const staffTargets: PostTargetsResponse = {
  groups: [
    { id: GROUP_1, name: 'Sub-14 Velocidade' },
    { id: GROUP_2, name: 'Sub-16 Saltos' },
  ],
  athletes: [
    { id: ATHLETE_1, name: 'Lucas Silva' },
    { id: ATHLETE_2, name: 'Ana Souza' },
  ],
};

const coachTargets: PostTargetsResponse = {
  groups: [{ id: GROUP_1, name: 'Sub-14 Velocidade' }],
  athletes: [{ id: ATHLETE_1, name: 'Lucas Silva' }],
};

function makePostDetail(overrides: Partial<PostDetail> = {}): PostDetail {
  return {
    id: POST_ID,
    type: 'notice',
    title: 'Treino de sábado confirmado',
    body: 'Cheguem às **08h00** com garrafa de água.',
    author: { userId: 'user-management', name: 'Marina Gestão' },
    important: false,
    pinnedAt: null,
    isPublic: false,
    commentsOpen: true,
    editedAt: null,
    createdAt: '2026-12-10T13:00:00.000Z',
    targets: [{ kind: 'group', groupId: GROUP_1, name: 'Sub-14 Velocidade' }],
    images: [],
    likeCount: 0,
    liked: false,
    commentCount: 0,
    poll: null,
    canEdit: true,
    canDelete: true,
    canPin: true,
    canManageComments: true,
    ...overrides,
  };
}

function makeImageFile(name: string, type = 'image/jpeg'): File {
  return new File([new Uint8Array([0xff, 0xd8, 0xff, 0xe0])], name, { type });
}

function mockTargets(response: PostTargetsResponse = staffTargets) {
  server.use(http.get('*/api/posts/targets', () => HttpResponse.json(response)));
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

describe('/mural/novo and /mural/:id/editar', () => {
  it('blocks athletes and guardians from using the composer routes', async () => {
    mockSession(athleteUser);
    renderRoutes('/mural/novo');
    expect(await screen.findByText('Você não tem permissão para ver isto.')).toBeVisible();
    expect(screen.queryByLabelText('Título')).toBeNull();

    mockSession(guardianUser);
    renderRoutes(`/mural/${POST_ID}/editar`);
    expect(await screen.findAllByText('Você não tem permissão para ver isto.')).not.toHaveLength(0);
  });

  it('shows a coach only their groups and athletes, with no pin, no public, and no Todos or role targets', async () => {
    mockSession(coachUser);
    mockTargets(coachTargets);

    renderRoutes('/mural/novo');

    expect(await screen.findByRole('heading', { name: 'Nova publicação' })).toBeVisible();
    expect(await screen.findByRole('checkbox', { name: 'Sub-14 Velocidade' })).toBeVisible();
    expect(screen.getByRole('checkbox', { name: 'Lucas Silva' })).toBeVisible();

    expect(screen.queryByRole('checkbox', { name: 'Todos' })).toBeNull();
    expect(screen.queryByRole('checkbox', { name: 'Treinadores' })).toBeNull();
    expect(screen.queryByRole('checkbox', { name: 'Atletas' })).toBeNull();
    expect(screen.queryByRole('checkbox', { name: 'Responsáveis' })).toBeNull();
    expect(screen.queryByRole('checkbox', { name: 'Fixar no topo' })).toBeNull();
    expect(screen.queryByRole('checkbox', { name: /Publicar no site/i })).toBeNull();

    expect(screen.getByRole('checkbox', { name: 'Importante' })).toBeVisible();
  });

  it('disables and excludes other targets when staff selects Todos', async () => {
    const user = userEvent.setup();
    mockSession(managementUser);
    mockTargets(staffTargets);

    renderRoutes('/mural/novo');

    const groupCheckbox = await screen.findByRole('checkbox', { name: 'Sub-14 Velocidade' });
    const roleCheckbox = screen.getByRole('checkbox', { name: 'Treinadores' });
    const athleteCheckbox = screen.getByRole('checkbox', { name: 'Lucas Silva' });
    const everyoneCheckbox = screen.getByRole('checkbox', { name: 'Todos' });

    expect(screen.getByRole('checkbox', { name: 'Fixar no topo' })).toBeVisible();
    expect(screen.getByRole('switch', { name: 'Publicar no site' })).toBeDisabled();

    await user.click(groupCheckbox);
    await user.click(roleCheckbox);
    expect(groupCheckbox).toBeChecked();
    expect(roleCheckbox).toBeChecked();

    await user.click(everyoneCheckbox);
    expect(everyoneCheckbox).toBeChecked();
    expect(groupCheckbox).toBeDisabled();
    expect(groupCheckbox).not.toBeChecked();
    expect(roleCheckbox).toBeDisabled();
    expect(roleCheckbox).not.toBeChecked();
    expect(athleteCheckbox).toBeDisabled();

    await user.click(everyoneCheckbox);
    expect(everyoneCheckbox).not.toBeChecked();
    expect(groupCheckbox).toBeEnabled();
    expect(roleCheckbox).toBeEnabled();
    expect(athleteCheckbox).toBeEnabled();
  });

  it('renders live Markdown preview via MarkdownView and keeps XSS vectors as plain text', async () => {
    const user = userEvent.setup();
    mockSession(managementUser);
    mockTargets(staffTargets);

    renderRoutes('/mural/novo');

    // Type picker offers Aviso, Notícia, Conquista and Enquete.
    const typeSelect = await screen.findByLabelText('Tipo');
    expect(within(typeSelect).getByRole('option', { name: 'Aviso' })).toBeInTheDocument();
    expect(within(typeSelect).getByRole('option', { name: 'Notícia' })).toBeInTheDocument();
    expect(within(typeSelect).getByRole('option', { name: 'Conquista' })).toBeInTheDocument();
    expect(within(typeSelect).getByRole('option', { name: 'Enquete' })).toBeInTheDocument();

    const bodyField = screen.getByLabelText('Texto');
    const sample =
      'Tragam **uniforme** e *água*.\n\n- Item 1\n- [link](https://escolinhajp.org)\n\n<script>alert(1)</script> [ruim](javascript:alert(1))';
    await user.click(bodyField);
    fireEvent.change(bodyField, { target: { value: sample } });

    const preview = screen.getByRole('region', { name: 'Pré-visualização' });
    expect(within(preview).getByText('uniforme').tagName).toBe('STRONG');
    expect(within(preview).getByText('água').tagName).toBe('EM');
    expect(within(preview).getByRole('link', { name: 'link' })).toHaveAttribute(
      'href',
      'https://escolinhajp.org',
    );
    expect(within(preview).getByText(/<script>alert\(1\)<\/script>/)).toBeVisible();
    expect(preview.querySelector('script')).toBeNull();
    expect(within(preview).queryByRole('link', { name: 'ruim' })).toBeNull();
  });

  it('blocks a 7th image in the form and uploads queued images after post creation with retry on failure', async () => {
    const user = userEvent.setup();
    mockSession(managementUser);
    mockTargets(staffTargets);
    mockMuralList();

    let createCalls = 0;
    const uploadedNames: string[] = [];
    const uploadedCaptions: Array<string | null> = [];
    let failSecondOnce = true;

    server.use(
      http.post('*/api/posts', async ({ request }) => {
        createCalls += 1;
        const body = (await request.json()) as { title?: string; body?: string | null };
        return HttpResponse.json(
          makePostDetail({
            id: POST_ID,
            title: body.title ?? '',
            body: body.body ?? null,
          }),
          { status: 201 },
        );
      }),
      http.put(`*/api/posts/${POST_ID}/images`, async ({ request }) => {
        const formData = await request.formData();
        const file = formData.get('file');
        const caption = formData.get('caption');
        const name = file instanceof File ? file.name : 'unknown';

        if (name === 'foto-2.jpg' && failSecondOnce) {
          failSecondOnce = false;
          return HttpResponse.json(
            errorBody('file_too_large', 'A imagem excede o limite permitido.'),
            { status: 413 },
          );
        }

        uploadedNames.push(name);
        uploadedCaptions.push(typeof caption === 'string' ? caption : null);
        const item: PostImageItem = {
          fileId: `file-${uploadedNames.length}`,
          position: uploadedNames.length - 1,
          caption: typeof caption === 'string' ? caption : null,
        };
        return HttpResponse.json(item, { status: 201 });
      }),
    );

    renderRoutes('/mural/novo');

    const fileInput = await screen.findByLabelText<HTMLInputElement>(/Adicionar imagem/i);

    // Add 6 images one by one.
    for (let i = 1; i <= 6; i += 1) {
      await user.upload(fileInput, makeImageFile(`foto-${i}.jpg`));
    }
    expect(screen.getByText('6 de 6 imagens')).toBeVisible();

    // Trying to add a 7th image is blocked with a pt-BR message.
    await user.upload(fileInput, makeImageFile('foto-7.jpg'));
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Uma publicação pode ter no máximo 6 imagens.',
    );
    expect(screen.getByText('6 de 6 imagens')).toBeVisible();

    // Remove 4 images so we test uploading 2 with caption and retry cleanly.
    for (let i = 0; i < 4; i += 1) {
      const removeButtons = screen.getAllByRole('button', { name: /Remover imagem/i });
      await user.click(removeButtons[removeButtons.length - 1]!);
    }
    expect(screen.getByText('2 de 6 imagens')).toBeVisible();

    // Add a caption to the first image.
    const caption1 = screen.getByLabelText('Legenda da imagem 1');
    await user.type(caption1, 'Largada dos 100 metros');

    await user.type(screen.getByLabelText('Título'), 'Fotos do treino');
    await user.type(screen.getByLabelText('Texto'), 'Veja as fotos de hoje.');
    await user.click(screen.getByRole('checkbox', { name: 'Todos' }));

    await user.click(screen.getByRole('button', { name: 'Publicar' }));

    // Post created once; first image uploaded, second failed and shows per-image error + retry.
    expect(await screen.findByText('A imagem excede o limite permitido.')).toBeVisible();
    expect(createCalls).toBe(1);
    expect(uploadedNames).toEqual(['foto-1.jpg']);
    expect(uploadedCaptions).toEqual(['Largada dos 100 metros']);

    // Retry the failed image without creating a duplicate post.
    await user.click(screen.getByRole('button', { name: 'Tentar novamente' }));

    await waitFor(() => {
      expect(uploadedNames).toEqual(['foto-1.jpg', 'foto-2.jpg']);
    });
    expect(createCalls).toBe(1);
  });

  it('shows a pt-BR message when pinning returns 409 too_many_pinned', async () => {
    const user = userEvent.setup();
    mockSession(managementUser);
    mockTargets(staffTargets);

    server.use(
      http.post('*/api/posts', () =>
        HttpResponse.json(
          errorBody(
            'too_many_pinned',
            'Já existem 3 publicações fixadas. Desafixe uma antes de fixar outra.',
          ),
          { status: 409 },
        ),
      ),
    );

    renderRoutes('/mural/novo');

    await user.type(await screen.findByLabelText('Título'), 'Aviso fixado');
    await user.type(screen.getByLabelText('Texto'), 'Conteúdo importante.');
    await user.click(screen.getByRole('checkbox', { name: 'Todos' }));
    await user.click(screen.getByRole('checkbox', { name: 'Fixar no topo' }));
    await user.click(screen.getByRole('button', { name: 'Publicar' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Já existem 3 publicações fixadas. Desafixe uma antes de fixar outra.',
    );
    expect(screen.getByLabelText('Título')).toHaveValue('Aviso fixado');
  });

  it('loads the post on edit, keeps the type read-only, and sends only changed fields in PATCH', async () => {
    const user = userEvent.setup();
    mockSession(managementUser);
    mockTargets(staffTargets);
    mockMuralList();

    const pollPost = makePostDetail({
      id: POST_ID,
      type: 'poll',
      title: 'Horário do treino extra',
      body: 'Escolha o melhor horário.',
      important: true,
      pinnedAt: null,
      commentsOpen: true,
      targets: [{ kind: 'group', groupId: GROUP_1, name: 'Sub-14 Velocidade' }],
      images: [{ fileId: FILE_1, position: 0, caption: 'Pista principal' }],
      poll: {
        view: 'full',
        multiple: false,
        closesAt: '2026-12-01T12:00:00.000Z',
        closedAt: null,
        hasVotes: true,
        isOpen: false,
        myOptionIds: [],
        canVote: false,
        canClose: false,
        totalVoters: 1,
        options: [
          {
            id: 'opt-1',
            position: 0,
            label: 'Manhã',
            voteCount: 1,
            voters: [{ userId: '00000000-0000-4000-8000-000000000099', name: 'Atleta' }],
          },
          { id: 'opt-2', position: 1, label: 'Tarde', voteCount: 0, voters: [] },
        ],
      },
    });

    let patchBody: Record<string, unknown> | null = null;
    let deletedFileId: string | null = null;

    server.use(
      http.get(`*/api/posts/${POST_ID}`, () => HttpResponse.json(pollPost)),
      http.patch(`*/api/posts/${POST_ID}`, async ({ request }) => {
        patchBody = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json({ ...pollPost, ...patchBody });
      }),
      http.delete(`*/api/posts/${POST_ID}/images/:fileId`, ({ params }) => {
        deletedFileId = String(params.fileId);
        return new HttpResponse(null, { status: 204 });
      }),
    );

    renderRoutes(`/mural/${POST_ID}/editar`);

    expect(await screen.findByRole('heading', { name: 'Editar publicação' })).toBeVisible();
    // Type is read-only and shows "Enquete" without breaking.
    expect(await screen.findByText('Enquete')).toBeVisible();
    expect(screen.queryByRole('combobox', { name: 'Tipo' })).toBeNull();

    // Existing image is displayed and can be removed.
    expect(screen.getByAltText('Pista principal')).toBeVisible();
    await user.click(screen.getByRole('button', { name: /Remover imagem/i }));
    await waitFor(() => {
      expect(deletedFileId).toBe(FILE_1);
    });

    // Edit ONLY the title.
    const titleInput = screen.getByLabelText('Título');
    await user.clear(titleInput);
    await user.type(titleInput, 'Horário atualizado do treino extra');
    await user.click(screen.getByRole('button', { name: 'Salvar alterações' }));

    await waitFor(() => {
      expect(patchBody).toEqual({ title: 'Horário atualizado do treino extra' });
    });
  });

  it('asks for confirmation before leaving with unsaved changes', async () => {
    const user = userEvent.setup();
    mockSession(managementUser);
    mockTargets(staffTargets);
    mockMuralList();

    const { router } = renderRoutes('/mural/novo');

    await user.type(await screen.findByLabelText('Título'), 'Rascunho não salvo');

    // beforeunload is prevented while dirty.
    const beforeUnload = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(beforeUnload);
    expect(beforeUnload.defaultPrevented).toBe(true);

    // Navigating away via Cancelar triggers the confirmation dialog.
    await user.click(screen.getByRole('button', { name: 'Cancelar' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Sair sem salvar?' });
    expect(dialog).toBeVisible();

    // Staying keeps the typed content.
    await user.click(within(dialog).getByRole('button', { name: 'Continuar editando' }));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(screen.getByLabelText('Título')).toHaveValue('Rascunho não salvo');

    // Leaving confirms and navigates to /mural.
    await user.click(screen.getByRole('button', { name: 'Cancelar' }));
    const dialog2 = await screen.findByRole('alertdialog', { name: 'Sair sem salvar?' });
    await user.click(within(dialog2).getByRole('button', { name: 'Sair sem salvar' }));

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/mural');
    });
  });

  it('reorders queued images before upload and preserves order in PUT requests', async () => {
    const user = userEvent.setup();
    mockSession(managementUser);
    mockTargets(staffTargets);
    mockMuralList();

    const uploadedOrder: Array<{ name: string; position: string | null }> = [];
    server.use(
      http.post('*/api/posts', () => HttpResponse.json(makePostDetail(), { status: 201 })),
      http.put(`*/api/posts/${POST_ID}/images`, async ({ request }) => {
        const formData = await request.formData();
        const file = formData.get('file');
        const position = formData.get('position');
        uploadedOrder.push({
          name: file instanceof File ? file.name : 'unknown',
          position: typeof position === 'string' ? position : null,
        });
        return HttpResponse.json(
          {
            fileId: `file-${uploadedOrder.length}`,
            position: uploadedOrder.length - 1,
            caption: null,
          },
          { status: 201 },
        );
      }),
    );

    renderRoutes('/mural/novo');
    const fileInput = await screen.findByLabelText<HTMLInputElement>(/Adicionar imagem/i);
    await user.upload(fileInput, makeImageFile('primeira.jpg'));
    await user.upload(fileInput, makeImageFile('segunda.jpg'));

    await user.click(screen.getByRole('button', { name: 'Mover imagem 2 para cima' }));

    await user.type(screen.getByLabelText('Título'), 'Ordem das fotos');
    await user.type(screen.getByLabelText('Texto'), 'Segunda foto primeiro.');
    await user.click(screen.getByRole('checkbox', { name: 'Todos' }));
    await user.click(screen.getByRole('button', { name: 'Publicar' }));

    await waitFor(() => {
      expect(uploadedOrder).toEqual([
        { name: 'segunda.jpg', position: '0' },
        { name: 'primeira.jpg', position: '1' },
      ]);
    });
  });

  it('shows validation errors in pt-BR and does not submit when required fields are empty', async () => {
    const user = userEvent.setup();
    mockSession(managementUser);
    mockTargets(staffTargets);

    let postCalls = 0;
    server.use(
      http.post('*/api/posts', () => {
        postCalls += 1;
        return HttpResponse.json(makePostDetail(), { status: 201 });
      }),
    );

    renderRoutes('/mural/novo');
    await screen.findByLabelText('Título');
    await user.click(screen.getByRole('button', { name: 'Publicar' }));

    expect(await screen.findByText('Informe o título da publicação.')).toBeVisible();
    expect(screen.getByText('Escreva o texto da publicação.')).toBeVisible();
    expect(screen.getByText('Escolha ao menos um destino.')).toBeVisible();
    expect(postCalls).toBe(0);
  });

  it('shows not-found and forbidden states when editing an unreachable or non-editable post', async () => {
    mockSession(managementUser);
    server.use(
      http.get(`*/api/posts/${POST_ID}`, () =>
        HttpResponse.json(errorBody('post_not_found', 'Publicação não encontrada.'), {
          status: 404,
        }),
      ),
    );

    renderRoutes(`/mural/${POST_ID}/editar`);
    expect(await screen.findByText('Publicação não encontrada.')).toBeVisible();

    server.use(
      http.get(`*/api/posts/${POST_ID}`, () =>
        HttpResponse.json(makePostDetail({ canEdit: false })),
      ),
    );
    renderRoutes(`/mural/${POST_ID}/editar`);
    expect(await screen.findByText('Você não tem permissão para ver isto.')).toBeVisible();
  });

  it('does not leave or discard new text edits when retrying a failed image upload on edit', async () => {
    const user = userEvent.setup();
    mockSession(managementUser);
    mockTargets(staffTargets);
    mockMuralList();

    const post = makePostDetail({
      id: POST_ID,
      title: 'Título original',
      body: 'Corpo original.',
    });
    const patchBodies: Array<Record<string, unknown>> = [];
    let failUploadOnce = true;

    server.use(
      http.get(`*/api/posts/${POST_ID}`, () => HttpResponse.json(post)),
      http.patch(`*/api/posts/${POST_ID}`, async ({ request }) => {
        const body = (await request.json()) as Record<string, unknown>;
        patchBodies.push(body);
        return HttpResponse.json({ ...post, ...body });
      }),
      http.put(`*/api/posts/${POST_ID}/images`, () => {
        if (failUploadOnce) {
          failUploadOnce = false;
          return HttpResponse.json(
            errorBody('file_too_large', 'A imagem excede o limite permitido.'),
            { status: 413 },
          );
        }
        return HttpResponse.json(
          { fileId: 'file-new', position: 0, caption: null },
          { status: 201 },
        );
      }),
    );

    const { router } = renderRoutes(`/mural/${POST_ID}/editar`);
    const fileInput = await screen.findByLabelText<HTMLInputElement>(/Adicionar imagem/i);
    await user.upload(fileInput, makeImageFile('nova.jpg'));
    await user.click(screen.getByRole('button', { name: 'Salvar alterações' }));

    expect(await screen.findByText('A imagem excede o limite permitido.')).toBeVisible();

    // User edits the title while the failed upload is still on screen, then retries the image.
    const titleInput = screen.getByLabelText('Título');
    await user.clear(titleInput);
    await user.type(titleInput, 'Título editado depois da falha');

    await user.click(screen.getByRole('button', { name: 'Tentar novamente' }));
    expect(await screen.findByText('Imagem enviada.')).toBeVisible();

    // Must stay on the edit route with the unsaved title intact until saved.
    expect(router.state.location.pathname).toBe(`/mural/${POST_ID}/editar`);
    expect(screen.getByLabelText('Título')).toHaveValue('Título editado depois da falha');
    expect(patchBodies).toEqual([]);

    await user.click(screen.getByRole('button', { name: 'Salvar alterações' }));
    await waitFor(() => {
      expect(patchBodies).toEqual([{ title: 'Título editado depois da falha' }]);
      expect(router.state.location.pathname).toBe('/mural');
    });
  });

  it('updates the saved baseline after PATCH so a subsequent save does not resend unchanged text', async () => {
    const user = userEvent.setup();
    mockSession(managementUser);
    mockTargets(staffTargets);
    mockMuralList();

    const post = makePostDetail({
      id: POST_ID,
      title: 'Título antigo',
      body: 'Corpo antigo.',
    });
    const patchBodies: Array<Record<string, unknown>> = [];
    let failUploadOnce = true;

    server.use(
      http.get(`*/api/posts/${POST_ID}`, () => HttpResponse.json(post)),
      http.patch(`*/api/posts/${POST_ID}`, async ({ request }) => {
        const body = (await request.json()) as Record<string, unknown>;
        patchBodies.push(body);
        return HttpResponse.json({ ...post, ...body });
      }),
      http.put(`*/api/posts/${POST_ID}/images`, () => {
        if (failUploadOnce) {
          failUploadOnce = false;
          return HttpResponse.json(
            errorBody('file_too_large', 'A imagem excede o limite permitido.'),
            { status: 413 },
          );
        }
        return HttpResponse.json(
          { fileId: 'file-ok', position: 0, caption: null },
          { status: 201 },
        );
      }),
    );

    const { router } = renderRoutes(`/mural/${POST_ID}/editar`);
    const titleInput = await screen.findByLabelText('Título');
    await user.clear(titleInput);
    await user.type(titleInput, 'Título salvo na primeira tentativa');

    const fileInput = screen.getByLabelText<HTMLInputElement>(/Adicionar imagem/i);
    await user.upload(fileInput, makeImageFile('anexo.jpg'));
    await user.click(screen.getByRole('button', { name: 'Salvar alterações' }));

    expect(await screen.findByText('A imagem excede o limite permitido.')).toBeVisible();
    expect(patchBodies).toEqual([{ title: 'Título salvo na primeira tentativa' }]);

    // Saving again without editing text must not resend the already-saved PATCH.
    await user.click(screen.getByRole('button', { name: 'Salvar alterações' }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/mural');
    });
    expect(patchBodies).toHaveLength(1);
  });

  it('preserves the chosen image order when a middle image fails and is retried', async () => {
    const user = userEvent.setup();
    mockSession(managementUser);
    mockTargets(staffTargets);
    mockMuralList();

    let failMiddleOnce = true;
    const uploads: Array<{ name: string; position: string | null }> = [];

    server.use(
      http.post('*/api/posts', () => HttpResponse.json(makePostDetail(), { status: 201 })),
      http.put(`*/api/posts/${POST_ID}/images`, async ({ request }) => {
        const formData = await request.formData();
        const file = formData.get('file');
        const position = formData.get('position');
        const name = file instanceof File ? file.name : 'unknown';

        if (name === 'meio.jpg' && failMiddleOnce) {
          failMiddleOnce = false;
          return HttpResponse.json(
            errorBody('file_too_large', 'Falha temporária na imagem do meio.'),
            { status: 413 },
          );
        }
        uploads.push({ name, position: typeof position === 'string' ? position : null });
        return HttpResponse.json(
          { fileId: `file-${uploads.length}`, position: Number(position ?? 0), caption: null },
          { status: 201 },
        );
      }),
    );

    const { router } = renderRoutes('/mural/novo');
    const fileInput = await screen.findByLabelText<HTMLInputElement>(/Adicionar imagem/i);
    await user.upload(fileInput, makeImageFile('inicio.jpg'));
    await user.upload(fileInput, makeImageFile('meio.jpg'));
    await user.upload(fileInput, makeImageFile('fim.jpg'));

    await user.type(screen.getByLabelText('Título'), 'Ordem preservada');
    await user.type(screen.getByLabelText('Texto'), 'Três fotos na ordem.');
    await user.click(screen.getByRole('checkbox', { name: 'Todos' }));
    await user.click(screen.getByRole('button', { name: 'Publicar' }));

    expect(await screen.findByText('Falha temporária na imagem do meio.')).toBeVisible();
    expect(uploads).toEqual([
      { name: 'inicio.jpg', position: '0' },
      { name: 'fim.jpg', position: '2' },
    ]);

    await user.click(screen.getByRole('button', { name: 'Tentar novamente' }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/mural');
    });
    expect(uploads).toEqual([
      { name: 'inicio.jpg', position: '0' },
      { name: 'fim.jpg', position: '2' },
      { name: 'meio.jpg', position: '1' },
    ]);
  });

  it('does not pull the user back to /mural if they choose Sair sem salvar during an upload', async () => {
    const user = userEvent.setup();
    mockSession(managementUser);
    mockTargets(staffTargets);
    mockMuralList();

    let resolveUpload!: () => void;
    const uploadStarted = new Promise<void>((resolve) => {
      server.use(
        http.post('*/api/posts', () => HttpResponse.json(makePostDetail(), { status: 201 })),
        http.put(`*/api/posts/${POST_ID}/images`, async () => {
          resolve();
          await new Promise<void>((done) => {
            resolveUpload = done;
          });
          return HttpResponse.json(
            { fileId: 'file-late', position: 0, caption: null },
            { status: 201 },
          );
        }),
        http.get('*/api/events', () => HttpResponse.json([])),
      );
    });

    const { router } = renderRoutes('/mural/novo');
    const fileInput = await screen.findByLabelText<HTMLInputElement>(/Adicionar imagem/i);
    await user.upload(fileInput, makeImageFile('lenta.jpg'));
    await user.type(screen.getByLabelText('Título'), 'Upload em andamento');
    await user.type(screen.getByLabelText('Texto'), 'Aguardando envio.');
    await user.click(screen.getByRole('checkbox', { name: 'Todos' }));
    await user.click(screen.getByRole('button', { name: 'Publicar' }));

    await uploadStarted;

    // User navigates to another page mid-upload and confirms leaving.
    await user.click(screen.getAllByRole('link', { name: 'Eventos' })[0]!);
    const dialog = await screen.findByRole('alertdialog', { name: 'Sair sem salvar?' });
    await user.click(within(dialog).getByRole('button', { name: 'Sair sem salvar' }));

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/eventos');
    });

    // When the in-flight upload resolves later, the user stays on /eventos.
    resolveUpload();
    await new Promise((done) => setTimeout(done, 20));
    expect(router.state.location.pathname).toBe('/eventos');
  });

  it('does not create a second post when removing a failed image and clicking Publicar again', async () => {
    const user = userEvent.setup();
    mockSession(managementUser);
    mockTargets(staffTargets);
    mockMuralList();

    let createCalls = 0;
    server.use(
      http.post('*/api/posts', () => {
        createCalls += 1;
        return HttpResponse.json(makePostDetail(), { status: 201 });
      }),
      http.put(`*/api/posts/${POST_ID}/images`, () =>
        HttpResponse.json(errorBody('file_too_large', 'A imagem excede o limite permitido.'), {
          status: 413,
        }),
      ),
    );

    const { router } = renderRoutes('/mural/novo');
    const fileInput = await screen.findByLabelText<HTMLInputElement>(/Adicionar imagem/i);
    await user.upload(fileInput, makeImageFile('falha.jpg'));
    await user.type(screen.getByLabelText('Título'), 'Sem duplicar post');
    await user.type(screen.getByLabelText('Texto'), 'Texto do aviso.');
    await user.click(screen.getByRole('checkbox', { name: 'Todos' }));
    await user.click(screen.getByRole('button', { name: 'Publicar' }));

    expect(await screen.findByText('A imagem excede o limite permitido.')).toBeVisible();
    expect(createCalls).toBe(1);

    await user.click(screen.getByRole('button', { name: 'Remover imagem 1' }));
    await user.click(screen.getByRole('button', { name: 'Publicar' }));

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/mural');
    });
    expect(createCalls).toBe(1);
  });

  it('offsets uploaded image position past existing images when editing', async () => {
    const user = userEvent.setup();
    mockSession(managementUser);
    mockTargets(staffTargets);
    mockMuralList();

    const postWithTwoImages = makePostDetail({
      id: POST_ID,
      images: [
        { fileId: FILE_1, position: 0, caption: 'Primeira' },
        { fileId: '77777777-7777-4777-8777-777777777777', position: 1, caption: 'Segunda' },
      ],
    });
    const uploadedPositions: Array<string | null> = [];

    server.use(
      http.get(`*/api/posts/${POST_ID}`, () => HttpResponse.json(postWithTwoImages)),
      http.put(`*/api/posts/${POST_ID}/images`, async ({ request }) => {
        const formData = await request.formData();
        const position = formData.get('position');
        uploadedPositions.push(typeof position === 'string' ? position : null);
        return HttpResponse.json(
          { fileId: 'file-3', position: Number(position ?? 0), caption: null },
          { status: 201 },
        );
      }),
    );

    const { router } = renderRoutes(`/mural/${POST_ID}/editar`);
    const fileInput = await screen.findByLabelText<HTMLInputElement>(/Adicionar imagem/i);
    await user.upload(fileInput, makeImageFile('terceira.jpg'));
    await user.click(screen.getByRole('button', { name: 'Salvar alterações' }));

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/mural');
    });
    expect(uploadedPositions).toEqual(['2']);
  });

  it('triggers the leave warning when only pending images are queued without text edits', async () => {
    const user = userEvent.setup();
    mockSession(managementUser);
    mockTargets(staffTargets);
    mockMuralList();

    renderRoutes('/mural/novo');
    const fileInput = await screen.findByLabelText<HTMLInputElement>(/Adicionar imagem/i);
    await user.upload(fileInput, makeImageFile('pendente.jpg'));

    await user.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(await screen.findByRole('alertdialog', { name: 'Sair sem salvar?' })).toBeVisible();
  });

  it('rejects files over 5 MB and unsupported file types with pt-BR messages', async () => {
    const user = userEvent.setup();
    mockSession(managementUser);
    mockTargets(staffTargets);

    renderRoutes('/mural/novo');
    const fileInput = await screen.findByLabelText<HTMLInputElement>(/Adicionar imagem/i);

    const tooLarge = new File([new Uint8Array(5 * 1024 * 1024 + 1)], 'grande.jpg', {
      type: 'image/jpeg',
    });
    await user.upload(fileInput, tooLarge);
    expect(screen.getByRole('alert')).toHaveTextContent(
      'A imagem passa de 5 MB. Escolha um arquivo menor.',
    );
    expect(screen.getByText('0 de 6 imagens')).toBeVisible();

    const badType = new File(['%PDF-1.4'], 'documento.pdf', { type: 'application/pdf' });
    fireEvent.change(fileInput, { target: { files: [badType] } });
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Envie imagens nos formatos JPEG, PNG ou WebP.',
    );
    expect(screen.getByText('0 de 6 imagens')).toBeVisible();
  });

  it('invalidates the highlights query after creating a post', async () => {
    const user = userEvent.setup();
    mockSession(managementUser);
    mockTargets(staffTargets);
    mockMuralList();

    let highlightsFetches = 0;
    server.use(
      http.get('*/api/posts/highlights', () => {
        highlightsFetches += 1;
        return HttpResponse.json({ items: [] });
      }),
      http.post('*/api/posts', () =>
        HttpResponse.json(makePostDetail({ important: true }), { status: 201 }),
      ),
    );

    const { router, queryClient } = renderRoutes('/mural/novo');
    queryClient.setQueryDefaults(getApiPostsHighlightsQueryKey(), { staleTime: Infinity });
    queryClient.setQueryData(getApiPostsHighlightsQueryKey(), { items: [] });

    await user.type(await screen.findByLabelText('Título'), 'Aviso importante');
    await user.type(screen.getByLabelText('Texto'), 'Treino alterado para 09h.');
    await user.click(screen.getByRole('checkbox', { name: 'Todos' }));
    await user.click(screen.getByRole('checkbox', { name: 'Importante' }));
    await user.click(screen.getByRole('button', { name: 'Publicar' }));

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/mural');
    });
    await waitFor(() => {
      expect(highlightsFetches).toBe(1);
    });
  });

  it('invalidates the highlights query after editing a post', async () => {
    const user = userEvent.setup();
    mockSession(managementUser);
    mockTargets(staffTargets);
    mockMuralList();

    let highlightsFetches = 0;
    server.use(
      http.get('*/api/posts/highlights', () => {
        highlightsFetches += 1;
        return HttpResponse.json({ items: [] });
      }),
      http.get(`*/api/posts/${POST_ID}`, () => HttpResponse.json(makePostDetail())),
      http.patch(`*/api/posts/${POST_ID}`, () =>
        HttpResponse.json(makePostDetail({ title: 'Título atualizado' })),
      ),
    );

    const { router, queryClient } = renderRoutes(`/mural/${POST_ID}/editar`);
    queryClient.setQueryDefaults(getApiPostsHighlightsQueryKey(), { staleTime: Infinity });
    queryClient.setQueryData(getApiPostsHighlightsQueryKey(), { items: [] });

    const titleInput = await screen.findByLabelText('Título');
    await user.clear(titleInput);
    await user.type(titleInput, 'Título atualizado');
    await user.click(screen.getByRole('button', { name: 'Salvar alterações' }));

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/mural');
    });
    await waitFor(() => {
      expect(highlightsFetches).toBe(1);
    });
  });
});
