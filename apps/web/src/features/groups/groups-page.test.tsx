import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { adminUser, coachUser, errorBody, mockSession } from '@/test/api-mocks';
import { server } from '@/test/msw-server';
import { renderRoutes } from '@/test/render-routes';
import {
  athleteOnlyUser,
  CATEGORY,
  deferred,
  group,
  LEVEL,
  managementUser,
  mockCatalogs,
  mockGroup,
  mockGroupList,
  mockGroupWrite,
  mockMembers,
  MODALITY,
  retired,
  sub14,
  sub16,
} from './test-fixtures';
import { pick } from '@/test/select';

describe('/grupos list', () => {
  it('lists the groups with their hints, member count and coaches', async () => {
    mockSession(managementUser);
    mockGroupList([sub14, sub16]);
    renderRoutes('/grupos');
    expect(await screen.findByRole('heading', { name: 'Grupos' })).toBeVisible();
    const card = await screen.findByRole('row', { name: 'Sub-14 manhã' });
    expect(within(card).getByRole('link', { name: 'Sub-14 manhã' })).toHaveAttribute(
      'href',
      '/grupos/g-sub14',
    );
    expect(within(card).getByText('Sub-14 · Iniciante · Corridas')).toBeVisible();
    expect(within(card).getByText(/Iniciante/)).toBeVisible();
    expect(within(card).getByText(/Corridas/)).toBeVisible();
    expect(within(card).getByText('2 atletas')).toBeVisible();
    expect(within(card).getByText(/Caio Treinador/)).toBeVisible();
    expect(
      within(await screen.findByRole('row', { name: 'Sub-16 tarde' })).getByText('5 atletas'),
    ).toBeVisible();
  });

  it('puts the groups the coach is on first', async () => {
    mockSession(coachUser);
    mockGroupList([sub16, sub14]);
    renderRoutes('/grupos');
    await screen.findByRole('row', { name: 'Sub-14 manhã' });
    const names = screen
      .getAllByRole('row')
      .map((item) => item.getAttribute('aria-label'))
      .filter((name) => name !== null);
    expect(names).toEqual(['Sub-14 manhã', 'Sub-16 tarde']);
    expect(
      within(screen.getByRole('row', { name: 'Sub-14 manhã' })).getByText('Meu grupo'),
    ).toBeVisible();
    expect(
      within(screen.getByRole('row', { name: 'Sub-16 tarde' })).queryByText('Meu grupo'),
    ).toBeNull();
  });

  it('asks for the active groups by default and for the deactivated ones on request', async () => {
    mockSession(managementUser);
    const calls = mockGroupList([retired]);
    renderRoutes('/grupos');
    await screen.findByRole('row', { name: 'Grupo antigo' });
    expect(calls[0]?.url.searchParams.get('active')).toBe('true');
    expect(screen.getByText('Desativado')).toBeVisible();

    await pick(userEvent.setup(), screen.getByLabelText('Situação'), 'Desativados');
    await waitFor(() => expect(calls.at(-1)?.url.searchParams.get('active')).toBe('false'));
    await pick(userEvent.setup(), screen.getByLabelText('Situação'), 'Todos');
    await waitFor(() => expect(calls.at(-1)?.url.searchParams.get('active')).toBe('all'));
  });

  it('searches by name', async () => {
    mockSession(managementUser);
    const calls = mockGroupList([sub14]);
    renderRoutes('/grupos');
    await screen.findByRole('row', { name: 'Sub-14 manhã' });
    await userEvent.setup().type(screen.getByLabelText('Buscar por nome'), 'manhã');
    await waitFor(() => expect(calls.at(-1)?.url.searchParams.get('search')).toBe('manhã'));
  });

  it('shows the empty state with "Novo grupo" in the header and in the empty state', async () => {
    mockSession(managementUser);
    mockGroupList([]);
    renderRoutes('/grupos');
    expect(await screen.findByText('Nenhum grupo ainda.')).toBeVisible();
    expect(screen.getAllByRole('button', { name: 'Novo grupo' })).toHaveLength(2);
    expect(screen.queryByRole('button', { name: 'Limpar filtros' })).not.toBeInTheDocument();
  });

  it('says nothing matches the filters and "Limpar filtros" resets search and situation', async () => {
    mockSession(managementUser);
    const calls = mockGroupList([]);
    const user = userEvent.setup();
    renderRoutes('/grupos');
    await screen.findByText('Nenhum grupo ainda.');
    const search = screen.getByLabelText('Buscar por nome');
    await user.type(search, 'zzz');
    expect(await screen.findByText('Nenhum resultado para os filtros aplicados.')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Novo grupo' })).toBeVisible();
    expect(screen.getAllByRole('button', { name: 'Limpar filtros' })).toHaveLength(1);

    await user.click(screen.getByRole('button', { name: 'Limpar filtros' }));
    expect(search).toHaveValue('');
    expect(await screen.findByText('Nenhum grupo ainda.')).toBeVisible();
    await waitFor(() => expect(calls.at(-1)?.url.searchParams.get('search')).toBeNull());
  });

  it('shows a loading state while the list loads', async () => {
    mockSession(managementUser);
    server.use(http.get('*/api/groups', () => new Promise(() => undefined)));
    renderRoutes('/grupos');
    expect(await screen.findByText('Carregando…')).toBeVisible();
  });

  it('shows an error state with a retry that loads the list again', async () => {
    mockSession(managementUser);
    let fail = true;
    server.use(
      http.get('*/api/groups', () =>
        fail
          ? HttpResponse.json(errorBody('internal_error', 'Erro interno.'), { status: 500 })
          : HttpResponse.json([sub14]),
      ),
    );
    renderRoutes('/grupos');
    expect(await screen.findByText('Não foi possível carregar os grupos.')).toBeVisible();
    fail = false;
    await userEvent.setup().click(screen.getByRole('button', { name: 'Tentar novamente' }));
    expect(await screen.findByRole('row', { name: 'Sub-14 manhã' })).toBeVisible();
  });

  it('tells someone without access that they cannot see the page', async () => {
    mockSession(athleteOnlyUser);
    renderRoutes('/grupos');
    expect(await screen.findByText('Você não tem permissão para ver esta página.')).toBeVisible();
  });
});

describe('create group dialog', () => {
  async function openDialog() {
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Novo grupo' }));
    return { user, dialog: await screen.findByRole('dialog', { name: 'Novo grupo' }) };
  }

  it('offers "Novo grupo" to a coach, since any coach can create one', async () => {
    mockSession(coachUser);
    mockGroupList([]);
    renderRoutes('/grupos');
    expect(await screen.findByRole('button', { name: 'Novo grupo' })).toBeVisible();
  });

  it('asks for the name before sending anything', async () => {
    mockSession(managementUser);
    mockGroupList([]);
    mockCatalogs();
    const calls = mockGroupWrite('post', '', { status: 201, body: sub14 });
    renderRoutes('/grupos');
    const { user, dialog } = await openDialog();
    await user.click(within(dialog).getByRole('button', { name: 'Criar grupo' }));
    expect(await within(dialog).findByText('Informe o nome do grupo.')).toBeVisible();
    expect(calls).toHaveLength(0);
  });

  it('creates the group with the colour and the hints and opens it', async () => {
    mockSession(managementUser);
    mockGroupList([]);
    mockCatalogs();
    const created = group({ id: 'g-new', name: 'Velocidade' });
    mockGroup(created);
    mockMembers('g-new', []);
    const calls = mockGroupWrite('post', '', { status: 201, body: created });
    const { router } = renderRoutes('/grupos');
    const { user, dialog } = await openDialog();

    await user.type(within(dialog).getByLabelText('Nome do grupo'), '  Velocidade ');
    await user.click(within(dialog).getByRole('radio', { name: 'Azul profundo' }));
    await pick(user, await within(dialog).findByLabelText('Nível recomendado'), 'Iniciante');
    await pick(user, within(dialog).getByLabelText('Categoria recomendada'), 'Sub-14');
    await user.click(await within(dialog).findByRole('checkbox', { name: 'Corridas' }));
    await user.click(within(dialog).getByRole('button', { name: 'Criar grupo' }));

    await waitFor(() => expect(router.state.location.pathname).toBe('/grupos/g-new'));
    expect(calls[0]?.body).toEqual({
      name: 'Velocidade',
      color: '#00336d',
      recommendedLevelId: LEVEL.beginner,
      recommendedCategoryId: CATEGORY.sub14,
      modalityIds: [MODALITY.running],
    });
  });

  it('names every colour, so the swatch is never the only cue', async () => {
    mockSession(adminUser);
    mockGroupList([]);
    mockCatalogs();
    renderRoutes('/grupos');
    const { dialog } = await openDialog();
    for (const name of [
      'Sem cor',
      'Azul JP',
      'Azul profundo',
      'Amarelo JP',
      'Índigo JP',
      'Cinza violeta',
    ]) {
      expect(within(dialog).getByRole('radio', { name })).toBeVisible();
    }
  });

  it('lists the new group after "Cancelar" was used while creating, without opening it', async () => {
    mockSession(managementUser);
    const groups = [sub14];
    mockGroupList(groups);
    mockCatalogs();
    const created = group({ id: 'g-new', name: 'Velocidade' });
    const answer = deferred();
    const writes = mockGroupWrite('post', '', {
      status: 201,
      body: created,
      hold: answer.promise,
      onSuccess: () => {
        groups.push(created);
      },
    });
    const { router } = renderRoutes('/grupos');
    const { user, dialog } = await openDialog();
    await user.type(within(dialog).getByLabelText('Nome do grupo'), 'Velocidade');
    await user.click(within(dialog).getByRole('button', { name: 'Criar grupo' }));
    await waitFor(() => expect(writes).toHaveLength(1));
    await user.click(within(dialog).getByRole('button', { name: 'Cancelar' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    answer.release();

    expect(await screen.findByRole('row', { name: 'Velocidade' })).toBeVisible();
    // Opening the new group belonged to the dialog that was left.
    expect(router.state.location.pathname).toBe('/grupos');
  });

  it('shows the API refusal in Portuguese and keeps what was typed', async () => {
    mockSession(managementUser);
    mockGroupList([]);
    mockCatalogs();
    mockGroupWrite('post', '', {
      status: 400,
      code: 'invalid_level',
      message: 'Escolha um nível técnico ativo da lista.',
    });
    renderRoutes('/grupos');
    const { user, dialog } = await openDialog();
    await user.type(within(dialog).getByLabelText('Nome do grupo'), 'Velocidade');
    await user.click(within(dialog).getByRole('button', { name: 'Criar grupo' }));
    expect(
      await within(dialog).findByText('Escolha um nível técnico ativo da lista.'),
    ).toBeVisible();
    expect(within(dialog).getByLabelText('Nome do grupo')).toHaveValue('Velocidade');
  });
});
