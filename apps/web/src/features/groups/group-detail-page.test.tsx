import type { Group } from '@escolinha/api-client';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { adminUser, coachUser, errorBody, mockSession } from '@/test/api-mocks';
import { server } from '@/test/msw-server';
import { inToasts, renderRoutes } from '@/test/render-routes';
import {
  ana,
  assisted,
  athleteOnlyUser,
  bia,
  caioLead,
  deferred,
  managementUser,
  mockCatalogs,
  mockGroupWrite,
  mockSuggestions,
  outsiderCoachUser,
  retired,
  sub14,
} from './test-fixtures';
import { openGroup, useFixedToday } from './test-helpers';

useFixedToday();

describe('/grupos/:id header and tabs', () => {
  it('shows the group, its hints and the three tabs', async () => {
    openGroup(managementUser, sub14, { today: [ana] });
    expect(await screen.findByRole('heading', { name: 'Sub-14 manhã' })).toBeVisible();
    const main = screen.getByRole('main');
    expect(within(main).getByRole('link', { name: 'Voltar aos grupos' })).toHaveAttribute(
      'href',
      '/grupos',
    );
    expect(screen.getByText(/Categoria Sub-14/)).toBeVisible();
    expect(screen.getByText(/Nível Iniciante/)).toBeVisible();
    expect(screen.getByText(/Corridas/)).toBeVisible();
    const tabs = screen.getByRole('tablist', { name: 'Seções do grupo' });
    expect(
      within(tabs)
        .getAllByRole('tab')
        .map((tab) => tab.textContent),
    ).toEqual(['Atletas', 'Treinadores', 'Sugestões']);
    expect(within(tabs).getByRole('tab', { name: 'Atletas' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
  });

  it('switches tabs', async () => {
    openGroup(managementUser, sub14, { today: [ana] });
    mockSuggestions('g-sub14', []);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('tab', { name: 'Treinadores' }));
    expect(screen.getByRole('tab', { name: 'Treinadores' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(await screen.findByRole('listitem', { name: 'Caio Treinador' })).toBeVisible();
    await user.click(screen.getByRole('tab', { name: 'Sugestões' }));
    expect(screen.getByRole('tab', { name: 'Sugestões' })).toHaveAttribute('aria-selected', 'true');
  });

  it('says so when the group does not exist', async () => {
    mockSession(managementUser);
    server.use(
      http.get('*/api/groups/g-gone', () =>
        HttpResponse.json(errorBody('group_not_found', 'Grupo não encontrado.'), { status: 404 }),
      ),
    );
    renderRoutes('/grupos/g-gone');
    expect(await screen.findByText('Grupo não encontrado.')).toBeVisible();
  });

  it.each([
    ['a group that does not exist', 404, 'group_not_found'],
    ['an id the API cannot read', 400, 'validation_failed'],
  ])('leads back to "Grupos" from %s, with no retry (DEV-185)', async (_, status, code) => {
    mockSession(managementUser);
    server.use(
      http.get('*/api/groups/g-gone', () => HttpResponse.json(errorBody(code, 'x'), { status })),
    );
    renderRoutes('/grupos/g-gone');

    expect(await screen.findByText('Grupo não encontrado.')).toBeVisible();
    expect(
      within(screen.getByRole('main')).getByRole('link', { name: 'Voltar aos grupos' }),
    ).toHaveAttribute('href', '/grupos');
    expect(screen.queryByRole('button', { name: 'Tentar novamente' })).not.toBeInTheDocument();
  });

  it('keeps the retry for another refused request (DEV-185)', async () => {
    mockSession(managementUser);
    server.use(
      http.get('*/api/groups/g-gone', () =>
        HttpResponse.json(errorBody('bad_request', 'x'), { status: 400 }),
      ),
    );
    renderRoutes('/grupos/g-gone');

    expect(await screen.findByRole('button', { name: 'Tentar novamente' })).toBeVisible();
    expect(screen.queryByText('Grupo não encontrado.')).not.toBeInTheDocument();
  });

  it('shows a loading state, then an error with a retry', async () => {
    mockSession(managementUser);
    let fail = true;
    server.use(
      http.get('*/api/groups/g-sub14', () =>
        fail
          ? HttpResponse.json(errorBody('internal_error', 'Erro interno.'), { status: 500 })
          : HttpResponse.json(sub14),
      ),
      http.get('*/api/groups/g-sub14/members', () => HttpResponse.json({ members: [] })),
    );
    renderRoutes('/grupos/g-sub14');
    expect(await screen.findByText('Não foi possível carregar o grupo.')).toBeVisible();
    fail = false;
    await userEvent.setup().click(screen.getByRole('button', { name: 'Tentar novamente' }));
    expect(await screen.findByRole('heading', { name: 'Sub-14 manhã' })).toBeVisible();
  });

  it('tells someone without access that they cannot see the page', async () => {
    mockSession(athleteOnlyUser);
    renderRoutes('/grupos/g-sub14');
    expect(await screen.findByText('Você não tem permissão para ver esta página.')).toBeVisible();
  });
});

describe('what each person may do on a group', () => {
  async function controls() {
    await screen.findByRole('heading', { name: /Sub-14|Saltos|Grupo antigo/ });
    const has = (name: string) => screen.queryByRole('button', { name }) !== null;
    // The roster has loaded once its list shows.
    await screen.findByRole('table', { name: 'Atletas do grupo' });
    return {
      edit: has('Editar grupo'),
      deactivate: has('Desativar grupo'),
      reactivate: has('Reativar grupo'),
      add: has('Adicionar atletas'),
      remove: screen.queryAllByRole('button', { name: /^Remover / }).length > 0,
    };
  }

  it('gives management every control', async () => {
    openGroup(managementUser, sub14, { today: [ana] });
    expect(await controls()).toEqual({
      edit: true,
      deactivate: true,
      reactivate: false,
      add: true,
      remove: true,
    });
  });

  it('gives the lead every control', async () => {
    openGroup(coachUser, sub14, { today: [ana] });
    expect(await controls()).toEqual({
      edit: true,
      deactivate: true,
      reactivate: false,
      add: true,
      remove: true,
    });
  });

  // Lead and assistant no longer differ (DEV-181).
  it('gives an assistant every control too', async () => {
    openGroup(coachUser, assisted, { today: [ana] });
    expect(await controls()).toEqual({
      edit: true,
      deactivate: true,
      reactivate: false,
      add: true,
      remove: true,
    });
  });

  it('keeps a coach who is not on the group read only', async () => {
    openGroup(outsiderCoachUser, sub14, { today: [ana] });
    expect(await controls()).toEqual({
      edit: false,
      deactivate: false,
      reactivate: false,
      add: false,
      remove: false,
    });
    expect(screen.getByText('Ana Lima')).toBeVisible();
  });

  it('shows a deactivated group read only, with only "Reativar grupo"', async () => {
    openGroup(coachUser, retired, { today: [ana] });
    expect(await controls()).toEqual({
      edit: false,
      deactivate: false,
      reactivate: true,
      add: false,
      remove: false,
    });
    expect(
      screen.getByText('Este grupo está desativado. Reative para fazer alterações.'),
    ).toBeVisible();
    expect(screen.queryByRole('tab', { name: 'Sugestões' })).not.toBeInTheDocument();
    expect(screen.getByText('Ana Lima')).toBeVisible();
  });

  it('offers "Reativar grupo" on a deactivated group to an assistant too (DEV-181)', async () => {
    openGroup(coachUser, { ...retired, coaches: [bia, caioLead] }, { today: [ana] });
    expect(await controls()).toEqual({
      edit: false,
      deactivate: false,
      reactivate: true,
      add: false,
      remove: false,
    });
  });
});

describe('deactivate and reactivate', () => {
  it('asks before deactivating, then deactivates the group', async () => {
    const { calls } = openGroup(adminUser, sub14, { today: [ana] });
    const writes = mockGroupWrite('post', '/g-sub14/deactivate', {
      status: 200,
      body: { ...sub14, active: false },
    });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Desativar grupo' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Desativar Sub-14 manhã?' });
    expect(within(dialog).getByText(/Os atletas e o histórico continuam no grupo/)).toBeVisible();
    expect(writes).toHaveLength(0);
    await user.click(within(dialog).getByRole('button', { name: 'Desativar' }));
    await inToasts().findByText('Grupo desativado.');
    expect(writes).toHaveLength(1);
    expect(calls.members.length).toBeGreaterThan(0);
  });

  it('reactivates a deactivated group', async () => {
    openGroup(managementUser, retired, { today: [ana] });
    const writes = mockGroupWrite('post', '/g-retired/reactivate', {
      status: 200,
      body: { ...retired, active: true },
    });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Reativar grupo' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Reativar Grupo antigo?' });
    await user.click(within(dialog).getByRole('button', { name: 'Reativar' }));
    await inToasts().findByText('Grupo reativado.');
    expect(writes).toHaveLength(1);
  });

  it('shows the refusal in Portuguese', async () => {
    openGroup(managementUser, sub14, { today: [] });
    mockGroupWrite('post', '/g-sub14/deactivate', {
      status: 403,
      code: 'forbidden',
      message: 'forbidden',
    });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Desativar grupo' }));
    const dialog = await screen.findByRole('alertdialog');
    await user.click(within(dialog).getByRole('button', { name: 'Desativar' }));
    expect(
      await within(dialog).findByText('Você não tem permissão para fazer isto.'),
    ).toBeVisible();
  });
});

describe('edit group', () => {
  it('opens the form filled in and sends the changed fields', async () => {
    openGroup(managementUser, sub14, { today: [] });
    mockCatalogs();
    const writes = mockGroupWrite('patch', '/g-sub14', {
      status: 200,
      body: { ...sub14, name: 'Sub-14 tarde' },
    });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Editar grupo' }));
    const dialog = await screen.findByRole('dialog', { name: 'Editar grupo' });
    const name = within(dialog).getByLabelText('Nome do grupo');
    expect(name).toHaveValue('Sub-14 manhã');
    expect(within(dialog).getByRole('radio', { name: 'Azul JP' })).toBeChecked();
    await user.clear(name);
    await user.type(name, 'Sub-14 tarde');
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));
    await screen.findByRole('heading', { name: /Sub-14/ });
    expect(writes[0]?.body).toMatchObject({ name: 'Sub-14 tarde', color: '#004fa6' });
  });
});

describe('closing a group dialog while it saves', () => {
  /** Opens `group`, then holds the write; the group reads as `after` once the API accepted it. */
  function openHeld(group: Group, method: 'post' | 'patch', path: string, after: Group) {
    openGroup(managementUser, group, { today: [] });
    mockSuggestions(group.id, []);
    let current = group;
    server.use(http.get(`*/api/groups/${group.id}`, () => HttpResponse.json(current)));
    const answer = deferred();
    const writes = mockGroupWrite(method, path, {
      status: 200,
      body: after,
      hold: answer.promise,
      onSuccess: () => {
        current = after;
      },
    });
    return { answer, writes, user: userEvent.setup() };
  }

  it('shows the new name after "Cancelar" was used while editing', async () => {
    const { user, answer, writes } = openHeld(sub14, 'patch', '/g-sub14', {
      ...sub14,
      name: 'Velocidade',
    });
    await user.click(await screen.findByRole('button', { name: 'Editar grupo' }));
    const dialog = await screen.findByRole('dialog', { name: 'Editar grupo' });
    const name = within(dialog).getByLabelText('Nome do grupo');
    await user.clear(name);
    await user.type(name, 'Velocidade');
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(writes).toHaveLength(1));
    await user.click(within(dialog).getByRole('button', { name: 'Cancelar' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    answer.release();

    expect(await screen.findByRole('heading', { name: 'Velocidade' })).toBeVisible();
  });

  it('shows the group deactivated after "Cancelar" was used while deactivating', async () => {
    const { user, answer, writes } = openHeld(sub14, 'post', '/g-sub14/deactivate', {
      ...sub14,
      active: false,
    });
    await user.click(await screen.findByRole('button', { name: 'Desativar grupo' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Desativar Sub-14 manhã?' });
    await user.click(within(dialog).getByRole('button', { name: 'Desativar' }));
    await waitFor(() => expect(writes).toHaveLength(1));
    await user.click(within(dialog).getByRole('button', { name: 'Cancelar' }));
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    answer.release();

    expect(await screen.findByRole('button', { name: 'Reativar grupo' })).toBeVisible();
    // The confirmation belonged to the dialog that was left.
    expect(inToasts().queryByText('Grupo desativado.')).not.toBeInTheDocument();
  });

  it('shows the group active again after "Cancelar" was used while reactivating', async () => {
    const { user, answer, writes } = openHeld(retired, 'post', '/g-retired/reactivate', {
      ...retired,
      active: true,
    });
    await user.click(await screen.findByRole('button', { name: 'Reativar grupo' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Reativar Grupo antigo?' });
    await user.click(within(dialog).getByRole('button', { name: 'Reativar' }));
    await waitFor(() => expect(writes).toHaveLength(1));
    await user.click(within(dialog).getByRole('button', { name: 'Cancelar' }));
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    answer.release();

    expect(await screen.findByRole('button', { name: 'Desativar grupo' })).toBeVisible();
    expect(inToasts().queryByText('Grupo reativado.')).not.toBeInTheDocument();
  });
});
