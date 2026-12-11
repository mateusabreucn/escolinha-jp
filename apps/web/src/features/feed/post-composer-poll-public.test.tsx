import type { CurrentUser, PostDetail, PostTargetsResponse } from '@escolinha/api-client';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { coachUser, errorBody, mockSession } from '@/test/api-mocks';
import { server } from '@/test/msw-server';
import { renderRoutes } from '@/test/render-routes';

const managementUser: CurrentUser = {
  id: 'user-management',
  personId: 'person-management',
  fullName: 'Marina Gestão',
  email: 'marina@example.com',
  roles: ['management'],
  derived: { athleteIds: [], guardianOfAthleteIds: [] },
};

const GROUP_1 = '11111111-1111-4111-8111-111111111111';
const POST_ID = '55555555-5555-4555-8555-555555555555';
const OPT_1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const OPT_2 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

const staffTargets: PostTargetsResponse = {
  groups: [{ id: GROUP_1, name: 'Sub-14 Velocidade' }],
  athletes: [],
};

const coachTargets: PostTargetsResponse = {
  groups: [{ id: GROUP_1, name: 'Sub-14 Velocidade' }],
  athletes: [],
};

function makePostDetail(overrides: Partial<PostDetail> = {}): PostDetail {
  return {
    id: POST_ID,
    type: 'notice',
    title: 'Comunicado importante',
    body: 'Texto do comunicado.',
    author: { userId: 'user-management', name: 'Marina Gestão' },
    important: false,
    pinnedAt: null,
    isPublic: false,
    commentsOpen: true,
    editedAt: null,
    createdAt: '2026-12-10T13:00:00.000Z',
    targets: [{ kind: 'everyone' }],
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

function makePollPostDetail(options: { hasVotes: boolean; totalVoters: number }): PostDetail {
  return makePostDetail({
    type: 'poll',
    title: 'Horário do treino extra',
    body: null,
    poll: {
      view: 'full',
      multiple: true,
      closesAt: '2099-05-10T21:30:00.000Z',
      closedAt: null,
      isOpen: true,
      hasVotes: options.hasVotes,
      canVote: false,
      canClose: true,
      myOptionIds: [],
      totalVoters: options.totalVoters,
      options: [
        { id: OPT_1, position: 0, label: 'Sábado 8h', voteCount: options.totalVoters, voters: [] },
        { id: OPT_2, position: 1, label: 'Domingo 9h', voteCount: 0, voters: [] },
      ],
    },
  });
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

describe('Post composer: poll builder and "Publicar no site" switch (DEV-281)', () => {
  it('creates a poll with options (add, remove, reorder), multiple choice, optional body, and closing date/time', async () => {
    const user = userEvent.setup();
    mockSession(managementUser);
    mockTargets(staffTargets);
    mockMuralList();

    let capturedBody: Record<string, unknown> | null = null;
    server.use(
      http.post('*/api/posts', async ({ request }) => {
        capturedBody = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json(makePollPostDetail({ hasVotes: false, totalVoters: 0 }), {
          status: 201,
        });
      }),
    );

    renderRoutes('/mural/novo');

    const typeSelect = await screen.findByLabelText('Tipo');
    await user.selectOptions(typeSelect, 'poll');

    await user.type(screen.getByLabelText('Título'), 'Qual dia prefere o treino extra?');

    // Body is optional for polls: leave it empty.
    const option1 = screen.getByLabelText('Opção 1');
    const option2 = screen.getByLabelText('Opção 2');
    await user.type(option1, 'Sexta à tarde');
    await user.type(option2, 'Sábado de manhã');

    // Add a 3rd option and a 4th option, then remove the 3rd, then move the last option up.
    await user.click(screen.getByRole('button', { name: 'Adicionar opção' }));
    await user.type(screen.getByLabelText('Opção 3'), 'Descartar');
    await user.click(screen.getByRole('button', { name: 'Adicionar opção' }));
    await user.type(screen.getByLabelText('Opção 4'), 'Domingo de manhã');

    await user.click(screen.getByRole('button', { name: 'Remover opção 3' }));
    await user.click(screen.getByRole('button', { name: 'Mover opção 3 para cima' }));

    await user.click(screen.getByRole('checkbox', { name: 'Permitir mais de uma resposta' }));

    fireEvent.change(screen.getByLabelText('Data de encerramento'), {
      target: { value: '2099-05-10' },
    });
    fireEvent.change(screen.getByLabelText('Hora de encerramento'), {
      target: { value: '18:30' },
    });

    await user.click(screen.getByRole('checkbox', { name: 'Todos' }));
    await user.click(screen.getByRole('button', { name: 'Publicar' }));

    await waitFor(() => {
      expect(capturedBody).not.toBeNull();
    });

    expect(capturedBody).toEqual({
      type: 'poll',
      title: 'Qual dia prefere o treino extra?',
      body: null,
      targets: [{ kind: 'everyone' }],
      important: false,
      commentsOpen: true,
      pollOptions: ['Sexta à tarde', 'Domingo de manhã', 'Sábado de manhã'],
      pollMultiple: true,
      pollClosesAt: '2099-05-10T21:30:00.000Z',
    });
  });

  it('blocks a poll with 1 option, blocks adding an 11th option, and blocks a past closing time in pt-BR', async () => {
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

    await user.selectOptions(await screen.findByLabelText('Tipo'), 'poll');
    await user.type(screen.getByLabelText('Título'), 'Enquete de teste');
    await user.click(screen.getByRole('checkbox', { name: 'Todos' }));

    // Cannot remove below 2 options.
    expect(screen.getByRole('button', { name: 'Remover opção 1' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Remover opção 2' })).toBeDisabled();

    // Only 1 option filled (2nd left blank) -> blocked with pt-BR error.
    await user.type(screen.getByLabelText('Opção 1'), 'Sim');
    await user.click(screen.getByRole('button', { name: 'Publicar' }));

    expect(await screen.findByText('A enquete precisa ter entre 2 e 10 opções.')).toBeVisible();
    expect(postCalls).toBe(0);

    // Fill 2nd option and add up to 10 options -> 11th option is blocked.
    await user.type(screen.getByLabelText('Opção 2'), 'Não');
    const addButton = screen.getByRole('button', { name: 'Adicionar opção' });
    for (let i = 3; i <= 10; i++) {
      await user.click(addButton);
      await user.type(screen.getByLabelText(`Opção ${i}`), `Escolha ${i}`);
    }
    expect(addButton).toBeDisabled();
    expect(screen.getByText('A enquete pode ter no máximo 10 opções.')).toBeVisible();

    // Past closing date/time -> blocked with pt-BR error.
    fireEvent.change(screen.getByLabelText('Data de encerramento'), {
      target: { value: '2020-01-01' },
    });
    fireEvent.change(screen.getByLabelText('Hora de encerramento'), {
      target: { value: '10:00' },
    });

    await user.click(screen.getByRole('button', { name: 'Publicar' }));
    expect(
      await screen.findByText('A data de encerramento da enquete deve estar no futuro.'),
    ).toBeVisible();
    expect(postCalls).toBe(0);
  });

  it('shows options and multiple-choice read-only after votes on edit while letting closing date change with minimal PATCH', async () => {
    const user = userEvent.setup();
    mockSession(managementUser);
    mockTargets(staffTargets);
    mockMuralList();

    let capturedPatch: Record<string, unknown> | null = null;
    server.use(
      http.get(`*/api/posts/${POST_ID}`, () =>
        HttpResponse.json(makePollPostDetail({ hasVotes: true, totalVoters: 3 })),
      ),
      http.patch(`*/api/posts/${POST_ID}`, async ({ request }) => {
        capturedPatch = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json(makePollPostDetail({ hasVotes: true, totalVoters: 3 }));
      }),
    );

    renderRoutes(`/mural/${POST_ID}/editar`);

    expect(await screen.findByDisplayValue('Horário do treino extra')).toBeVisible();
    expect(screen.getByText(/já recebeu votos/i)).toBeVisible();

    const opt1 = screen.getByLabelText('Opção 1');
    const opt2 = screen.getByLabelText('Opção 2');
    expect(opt1).toBeDisabled();
    expect(opt1).toHaveValue('Sábado 8h');
    expect(opt2).toBeDisabled();
    expect(opt2).toHaveValue('Domingo 9h');

    expect(screen.queryByRole('button', { name: 'Adicionar opção' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Remover opção 1' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Mover opção 1 para baixo' })).toBeNull();

    const multipleCheckbox = screen.getByRole('checkbox', {
      name: 'Permitir mais de uma resposta',
    });
    expect(multipleCheckbox).toBeDisabled();
    expect(multipleCheckbox).toBeChecked();

    // Closing date and time remain editable.
    const dateInput = screen.getByLabelText('Data de encerramento');
    const timeInput = screen.getByLabelText('Hora de encerramento');
    expect(dateInput).toBeEnabled();
    expect(timeInput).toBeEnabled();
    expect(dateInput).toHaveValue('2099-05-10');
    expect(timeInput).toHaveValue('18:30');

    fireEvent.change(dateInput, { target: { value: '2099-05-12' } });
    fireEvent.change(timeInput, { target: { value: '20:00' } });

    await user.click(screen.getByRole('button', { name: 'Salvar alterações' }));

    await waitFor(() => {
      expect(capturedPatch).not.toBeNull();
    });

    expect(capturedPatch).toEqual({
      pollClosesAt: '2099-05-12T23:00:00.000Z',
    });
  });

  it('hides the "Publicar no site" switch for coaches', async () => {
    mockSession(coachUser);
    mockTargets(coachTargets);

    renderRoutes('/mural/novo');

    expect(await screen.findByRole('heading', { name: 'Nova publicação' })).toBeVisible();
    expect(screen.queryByRole('switch', { name: 'Publicar no site' })).toBeNull();
    expect(screen.queryByText(/Publicar no site/i)).toBeNull();
  });

  it('disables "Publicar no site" with pt-BR reasons for targeted posts and polls, shows notice when on, and has no confirmation checkbox', async () => {
    const user = userEvent.setup();
    mockSession(managementUser);
    mockTargets(staffTargets);

    renderRoutes('/mural/novo');

    const publicSwitch = await screen.findByRole('switch', { name: 'Publicar no site' });

    // No target selected -> disabled with Todos explanation.
    expect(publicSwitch).toBeDisabled();
    expect(publicSwitch).not.toBeChecked();
    expect(
      screen.getByText('Selecione apenas "Todos" como destino para publicar no site.'),
    ).toBeVisible();

    // Group target selected -> still disabled.
    await user.click(await screen.findByRole('checkbox', { name: 'Sub-14 Velocidade' }));
    expect(publicSwitch).toBeDisabled();

    // Select "Todos" -> enabled!
    await user.click(screen.getByRole('checkbox', { name: 'Todos' }));
    expect(publicSwitch).toBeEnabled();

    // Turn ON -> exact notice appears, no confirmation checkbox, no photo-athlete picker.
    await user.click(publicSwitch);
    expect(publicSwitch).toBeChecked();
    expect(
      screen.getByText('Este post ficará visível para qualquer pessoa na internet'),
    ).toBeVisible();
    expect(screen.queryByRole('checkbox', { name: /confirm|autoriz|imagem/i })).toBeNull();
    expect(screen.queryByText(/atletas nas fotos/i)).toBeNull();

    // Switching type to Enquete turns it OFF and disables it with poll reason.
    await user.selectOptions(screen.getByLabelText('Tipo'), 'poll');
    expect(publicSwitch).toBeDisabled();
    expect(publicSwitch).not.toBeChecked();
    expect(
      screen.queryByText('Este post ficará visível para qualquer pessoa na internet'),
    ).toBeNull();
    expect(screen.getByText('Enquetes não podem ser publicadas no site.')).toBeVisible();

    // Switch back to Aviso (Todos is still selected) -> enabled again, still OFF.
    await user.selectOptions(screen.getByLabelText('Tipo'), 'notice');
    expect(publicSwitch).toBeEnabled();
    expect(publicSwitch).not.toBeChecked();

    // Turn ON, then uncheck Todos -> automatically turns OFF and disables.
    await user.click(publicSwitch);
    expect(publicSwitch).toBeChecked();
    await user.click(screen.getByRole('checkbox', { name: 'Todos' }));
    expect(publicSwitch).not.toBeChecked();
    expect(publicSwitch).toBeDisabled();
  });

  it('allows editing poll options and multiple-choice when the poll has no votes yet, sending minimal PATCH', async () => {
    const user = userEvent.setup();
    mockSession(managementUser);
    mockTargets(staffTargets);
    mockMuralList();

    let capturedPatch: Record<string, unknown> | null = null;
    server.use(
      http.get(`*/api/posts/${POST_ID}`, () =>
        HttpResponse.json(makePollPostDetail({ hasVotes: false, totalVoters: 0 })),
      ),
      http.patch(`*/api/posts/${POST_ID}`, async ({ request }) => {
        capturedPatch = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json(makePollPostDetail({ hasVotes: false, totalVoters: 0 }));
      }),
    );

    renderRoutes(`/mural/${POST_ID}/editar`);

    const opt1 = await screen.findByLabelText('Opção 1');
    expect(opt1).toBeEnabled();
    await user.click(screen.getByRole('button', { name: 'Adicionar opção' }));
    await user.type(screen.getByLabelText('Opção 3'), 'Segunda 19h');
    await user.click(screen.getByRole('checkbox', { name: 'Permitir mais de uma resposta' }));

    await user.click(screen.getByRole('button', { name: 'Salvar alterações' }));

    await waitFor(() => {
      expect(capturedPatch).not.toBeNull();
    });

    expect(capturedPatch).toEqual({
      pollOptions: ['Sábado 8h', 'Domingo 9h', 'Segunda 19h'],
      pollMultiple: false,
    });
  });

  it('sends isPublic: true on POST when turned on by management', async () => {
    const user = userEvent.setup();
    mockSession(managementUser);
    mockTargets(staffTargets);
    mockMuralList();

    let createdBody: Record<string, unknown> | null = null;
    server.use(
      http.post('*/api/posts', async ({ request }) => {
        createdBody = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json(makePostDetail({ isPublic: true }), { status: 201 });
      }),
    );

    renderRoutes('/mural/novo');
    await user.type(await screen.findByLabelText('Título'), 'Notícia pública');
    await user.type(screen.getByLabelText('Texto'), 'Texto para o site.');
    await user.click(await screen.findByRole('checkbox', { name: 'Todos' }));
    await user.click(screen.getByRole('switch', { name: 'Publicar no site' }));
    await user.click(screen.getByRole('button', { name: 'Publicar' }));

    await waitFor(() => {
      expect(createdBody).not.toBeNull();
    });
    expect(createdBody).toMatchObject({ isPublic: true });
  });

  it('toggles isPublic on PATCH with minimal diff', async () => {
    const user = userEvent.setup();
    mockSession(managementUser);
    mockTargets(staffTargets);
    mockMuralList();

    let patchedBody: Record<string, unknown> | null = null;
    server.use(
      http.get(`*/api/posts/${POST_ID}`, () =>
        HttpResponse.json(makePostDetail({ isPublic: true })),
      ),
      http.patch(`*/api/posts/${POST_ID}`, async ({ request }) => {
        patchedBody = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json(makePostDetail({ isPublic: false }));
      }),
    );

    renderRoutes(`/mural/${POST_ID}/editar`);
    const editSwitch = await screen.findByRole('switch', { name: 'Publicar no site' });
    expect(editSwitch).toBeChecked();
    await user.click(editSwitch);
    await user.click(screen.getByRole('button', { name: 'Salvar alterações' }));

    await waitFor(() => {
      expect(patchedBody).not.toBeNull();
    });
    expect(patchedBody).toEqual({ isPublic: false });
  });

  it('displays pt-BR message when POST returns public_requires_everyone', async () => {
    const user = userEvent.setup();
    mockSession(managementUser);
    mockTargets(staffTargets);
    server.use(
      http.post('*/api/posts', () =>
        HttpResponse.json(errorBody('public_requires_everyone', ''), { status: 400 }),
      ),
    );

    renderRoutes('/mural/novo');
    await user.type(await screen.findByLabelText('Título'), 'Post público');
    await user.type(screen.getByLabelText('Texto'), 'Corpo do post.');
    await user.click(await screen.findByRole('checkbox', { name: 'Todos' }));
    await user.click(screen.getByRole('switch', { name: 'Publicar no site' }));
    await user.click(screen.getByRole('button', { name: 'Publicar' }));

    expect(
      await screen.findByText('Publicações no site devem ser direcionadas para todos.'),
    ).toBeVisible();
  });

  it('displays pt-BR message when POST returns public_poll_not_allowed', async () => {
    const user = userEvent.setup();
    mockSession(managementUser);
    mockTargets(staffTargets);
    server.use(
      http.post('*/api/posts', () =>
        HttpResponse.json(errorBody('public_poll_not_allowed', ''), { status: 400 }),
      ),
    );

    renderRoutes('/mural/novo');
    await user.selectOptions(await screen.findByLabelText('Tipo'), 'poll');
    await user.type(screen.getByLabelText('Título'), 'Enquete');
    await user.type(screen.getByLabelText('Opção 1'), 'A');
    await user.type(screen.getByLabelText('Opção 2'), 'B');
    await user.click(await screen.findByRole('checkbox', { name: 'Todos' }));
    await user.click(screen.getByRole('button', { name: 'Publicar' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Enquetes não podem ser publicadas no site.');
  });

  it('displays pt-BR message when PATCH returns poll_options_locked', async () => {
    const user = userEvent.setup();
    mockSession(managementUser);
    mockTargets(staffTargets);
    server.use(
      http.get(`*/api/posts/${POST_ID}`, () =>
        HttpResponse.json(makePollPostDetail({ hasVotes: false, totalVoters: 0 })),
      ),
      http.patch(`*/api/posts/${POST_ID}`, () =>
        HttpResponse.json(errorBody('poll_options_locked', ''), { status: 409 }),
      ),
    );

    renderRoutes(`/mural/${POST_ID}/editar`);
    const opt1 = await screen.findByLabelText('Opção 1');
    await user.clear(opt1);
    await user.type(opt1, 'Sábado 10h');
    await user.click(screen.getByRole('button', { name: 'Salvar alterações' }));

    const form = screen.getByRole('button', { name: 'Salvar alterações' }).closest('form');
    expect(
      await within(form!).findByText(
        'As opções da enquete não podem ser alteradas após o primeiro voto.',
      ),
    ).toBeVisible();
  });

  it('blocks a poll with two filled options plus a blank option and sends nothing', async () => {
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

    await user.selectOptions(await screen.findByLabelText('Tipo'), 'poll');
    await user.type(screen.getByLabelText('Título'), 'Enquete com opção em branco');
    await user.type(screen.getByLabelText('Opção 1'), 'Manhã');
    await user.type(screen.getByLabelText('Opção 2'), 'Tarde');
    await user.click(screen.getByRole('button', { name: 'Adicionar opção' }));
    await user.click(screen.getByRole('checkbox', { name: 'Todos' }));

    await user.click(screen.getByRole('button', { name: 'Publicar' }));

    expect(await screen.findByText('Preencha ou remova as opções em branco.')).toBeVisible();
    expect(postCalls).toBe(0);
  });

  it('blocks a closing date without a time and a time without a date, sending nothing', async () => {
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

    await user.selectOptions(await screen.findByLabelText('Tipo'), 'poll');
    await user.type(screen.getByLabelText('Título'), 'Enquete com encerramento incompleto');
    await user.type(screen.getByLabelText('Opção 1'), 'Sim');
    await user.type(screen.getByLabelText('Opção 2'), 'Não');
    await user.click(screen.getByRole('checkbox', { name: 'Todos' }));

    const dateInput = screen.getByLabelText('Data de encerramento');
    const timeInput = screen.getByLabelText('Hora de encerramento');

    // Date set without time -> shows pt-BR error and sends nothing.
    fireEvent.change(dateInput, { target: { value: '2099-05-10' } });
    await user.click(screen.getByRole('button', { name: 'Publicar' }));
    expect(await screen.findByText('Informe a hora de encerramento.')).toBeVisible();
    expect(postCalls).toBe(0);

    // Clear date and set time without date -> shows pt-BR error and sends nothing.
    fireEvent.change(dateInput, { target: { value: '' } });
    fireEvent.change(timeInput, { target: { value: '18:30' } });
    await user.click(screen.getByRole('button', { name: 'Publicar' }));
    expect(await screen.findByText('Informe a data de encerramento.')).toBeVisible();
    expect(postCalls).toBe(0);
  });
});
