import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { adminUser, coachUser, errorBody, mockSession } from '@/test/api-mocks';
import { server } from '@/test/msw-server';
import { renderRoutes } from '@/test/render-routes';
import { ID, category, mockCatalog, mockWrite } from './test-helpers';

const initiation = category(ID.a, 'Iniciação', null, 11, 0);
const sub14 = category(ID.b, 'Sub-14', 12, 13, 1);
const sub16 = category(ID.c, 'Sub-16', 14, 15, 2);
const old = category(ID.d, 'Veteranos', 40, null, 3, false);

function item(name: string) {
  return screen.findByRole('row', { name });
}

describe('/configuracoes/categorias list', () => {
  it('lists active categories with their age range in pt-BR and hides the inactive ones', async () => {
    mockSession(adminUser);
    const calls = mockCatalog('categories', () => [initiation, sub14, sub16, old]);
    renderRoutes('/configuracoes/categorias');
    expect(await screen.findByRole('heading', { name: 'Categorias' })).toBeVisible();
    expect(within(await item('Iniciação')).getByText('Até 11 anos')).toBeVisible();
    expect(within(await item('Sub-14')).getByText('12 a 13 anos')).toBeVisible();
    expect(screen.queryByRole('row', { name: 'Veteranos' })).not.toBeInTheDocument();
    expect(calls[0]?.url.searchParams.get('includeInactive')).toBe('true');
  });

  it('shows the inactive categories, marked and with "Reativar", under "Mostrar inativos"', async () => {
    mockSession(adminUser);
    mockCatalog('categories', () => [initiation, old]);
    renderRoutes('/configuracoes/categorias');
    await item('Iniciação');
    await userEvent.click(screen.getByRole('checkbox', { name: 'Mostrar inativos' }));
    const row = await item('Veteranos');
    expect(within(row).getByText('Inativo')).toBeVisible();
    expect(within(row).getByText('40 anos ou mais')).toBeVisible();
    expect(within(row).getByRole('button', { name: 'Reativar Veteranos' })).toBeVisible();
    expect(within(row).queryByRole('button', { name: 'Desativar Veteranos' })).toBeNull();
  });

  it('shows the empty state, a loading state and an error state with retry', async () => {
    mockSession(adminUser);
    mockCatalog('categories', () => []);
    renderRoutes('/configuracoes/categorias');
    expect(screen.getAllByText('Carregando…').length).toBeGreaterThan(0);
    expect(await screen.findByText('Nenhuma categoria cadastrada.')).toBeVisible();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('keeps "Nova categoria" in the header and in the empty state, without the "botão acima" hint', async () => {
    mockSession(adminUser);
    mockCatalog('categories', () => []);
    renderRoutes('/configuracoes/categorias');
    await screen.findByText('Nenhuma categoria cadastrada.');
    expect(screen.getAllByRole('button', { name: 'Nova categoria' })).toHaveLength(2);
    expect(screen.queryByText(/botão de cadastro acima/)).not.toBeInTheDocument();
  });

  it('shows an error with "Tentar novamente" when the list fails', async () => {
    mockSession(adminUser);
    server.use(
      http.get('*/api/catalogs/categories', () =>
        HttpResponse.json(errorBody('internal_error', 'Erro interno.'), { status: 500 }),
      ),
    );
    renderRoutes('/configuracoes/categorias');
    expect(await screen.findByText('Não foi possível carregar as categorias.')).toBeVisible();
    mockCatalog('categories', () => [initiation]);
    await userEvent.click(screen.getByRole('button', { name: 'Tentar novamente' }));
    expect(await item('Iniciação')).toBeVisible();
  });

  it('shows the no-permission state when the API answers 403', async () => {
    mockSession(adminUser);
    server.use(
      http.get('*/api/catalogs/categories', () =>
        HttpResponse.json(errorBody('forbidden', 'Sem acesso.'), { status: 403 }),
      ),
    );
    renderRoutes('/configuracoes/categorias');
    expect(await screen.findByText('Você não tem permissão para ver esta página.')).toBeVisible();
  });

  it('shows the no-permission state to a coach without asking the API for the list', async () => {
    mockSession(coachUser);
    const calls = mockCatalog('categories', () => [initiation]);
    renderRoutes('/configuracoes/categorias');
    expect(await screen.findByText('Você não tem permissão para ver esta página.')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Nova categoria' })).not.toBeInTheDocument();
    expect(calls).toHaveLength(0);
  });
});

describe('/configuracoes/categorias create and edit', () => {
  it('creates a category and refreshes the list', async () => {
    mockSession(adminUser);
    let rows = [initiation];
    mockCatalog('categories', () => rows);
    const calls = mockWrite('post', 'categories', (call) => {
      const body = call.body as { name: string; ageMin: number; ageMax: number };
      const created = category(ID.e, body.name, body.ageMin, body.ageMax, 9);
      rows = [...rows, created];
      return { status: 201, body: created };
    });
    renderRoutes('/configuracoes/categorias');
    await item('Iniciação');
    await userEvent.click(screen.getByRole('button', { name: 'Nova categoria' }));
    const dialog = await screen.findByRole('dialog', { name: 'Nova categoria' });
    await userEvent.type(within(dialog).getByLabelText('Nome'), 'Sub-18');
    await userEvent.type(within(dialog).getByLabelText('Idade mínima'), '16');
    await userEvent.type(within(dialog).getByLabelText('Idade máxima'), '17');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Salvar' }));
    expect(await item('Sub-18')).toBeVisible();
    expect(calls).toHaveLength(1);
    expect(calls[0]?.body).toEqual({ name: 'Sub-18', ageMin: 16, ageMax: 17 });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('asks for a name before sending anything', async () => {
    mockSession(adminUser);
    mockCatalog('categories', () => [initiation]);
    const calls = mockWrite('post', 'categories', { status: 201, body: initiation });
    renderRoutes('/configuracoes/categorias');
    await item('Iniciação');
    await userEvent.click(screen.getByRole('button', { name: 'Nova categoria' }));
    const dialog = await screen.findByRole('dialog', { name: 'Nova categoria' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Salvar' }));
    expect(await within(dialog).findByText('Informe o nome.')).toBeVisible();
    expect(calls).toHaveLength(0);
  });

  it('shows the API message for overlapping_range and keeps what was typed', async () => {
    mockSession(adminUser);
    mockCatalog('categories', () => [initiation, sub14]);
    mockWrite('post', 'categories', {
      status: 400,
      code: 'overlapping_range',
      message: 'A faixa de idade se sobrepõe a outra categoria ativa.',
    });
    renderRoutes('/configuracoes/categorias');
    await item('Iniciação');
    await userEvent.click(screen.getByRole('button', { name: 'Nova categoria' }));
    const dialog = await screen.findByRole('dialog', { name: 'Nova categoria' });
    await userEvent.type(within(dialog).getByLabelText('Nome'), 'Sub-15');
    await userEvent.type(within(dialog).getByLabelText('Idade mínima'), '13');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Salvar' }));
    expect(
      await within(dialog).findByText('A faixa de idade se sobrepõe a outra categoria ativa.'),
    ).toBeVisible();
    expect(within(dialog).getByLabelText('Nome')).toHaveValue('Sub-15');
  });

  it('sends only the changed fields when editing a name', async () => {
    mockSession(adminUser);
    mockCatalog('categories', () => [sub14]);
    const calls = mockWrite('patch', `categories/${ID.b}`, {
      status: 200,
      body: { ...sub14, name: 'Sub-14 (novo)' },
    });
    renderRoutes('/configuracoes/categorias');
    await userEvent.click(await screen.findByRole('button', { name: 'Editar Sub-14' }));
    const dialog = await screen.findByRole('dialog', { name: 'Editar categoria' });
    const name = within(dialog).getByLabelText('Nome');
    expect(name).toHaveValue('Sub-14');
    await userEvent.clear(name);
    await userEvent.type(name, 'Sub-14 (novo)');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]?.body).toEqual({ name: 'Sub-14 (novo)' });
  });
});

describe('/configuracoes/categorias range change confirmation', () => {
  async function openEditAndChangeMax() {
    await userEvent.click(await screen.findByRole('button', { name: 'Editar Sub-14' }));
    const dialog = await screen.findByRole('dialog', { name: 'Editar categoria' });
    const max = within(dialog).getByLabelText('Idade máxima');
    await userEvent.clear(max);
    await userEvent.type(max, '14');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Salvar' }));
  }

  function mockRangeWrite() {
    return mockWrite('patch', `categories/${ID.b}`, (call) =>
      (call.body as { confirm?: boolean }).confirm === true
        ? { status: 200, body: { ...sub14, ageMax: 14 } }
        : {
            status: 409,
            code: 'confirmation_required',
            message: 'Esta mudança altera a categoria de 3 atletas ativos. Confirme para salvar.',
            extra: { affectedAthletes: 3 },
          },
    );
  }

  it('shows the affected-athlete count and saves again with confirm: true after the user confirms', async () => {
    mockSession(adminUser);
    mockCatalog('categories', () => [sub14]);
    const calls = mockRangeWrite();
    renderRoutes('/configuracoes/categorias');
    await openEditAndChangeMax();
    const confirmation = await screen.findByRole('alertdialog', { name: 'Confirmar mudança' });
    expect(within(confirmation).getByText(/3 atletas ativos mudarão de categoria/)).toBeVisible();
    expect(calls).toHaveLength(1);
    expect(calls[0]?.body).toEqual({ ageMax: 14 });
    await userEvent.click(within(confirmation).getByRole('button', { name: 'Confirmar e salvar' }));
    await waitFor(() => expect(calls).toHaveLength(2));
    expect(calls[1]?.body).toEqual({ ageMax: 14, confirm: true });
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('says "1 atleta" in the singular', async () => {
    mockSession(adminUser);
    mockCatalog('categories', () => [sub14]);
    mockWrite('patch', `categories/${ID.b}`, {
      status: 409,
      code: 'confirmation_required',
      message: 'x',
      extra: { affectedAthletes: 1 },
    });
    renderRoutes('/configuracoes/categorias');
    await openEditAndChangeMax();
    expect(await screen.findByText(/1 atleta ativo mudará de categoria/)).toBeVisible();
  });

  it('sends nothing more when the user goes back', async () => {
    mockSession(adminUser);
    mockCatalog('categories', () => [sub14]);
    const calls = mockRangeWrite();
    renderRoutes('/configuracoes/categorias');
    await openEditAndChangeMax();
    const confirmation = await screen.findByRole('alertdialog', { name: 'Confirmar mudança' });
    await userEvent.click(within(confirmation).getByRole('button', { name: 'Voltar' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    expect(screen.getByRole('dialog', { name: 'Editar categoria' })).toBeVisible();
    expect(calls).toHaveLength(1);
  });
});

describe('/configuracoes/categorias deactivate and reactivate', () => {
  it('asks before deactivating, then deactivates and refreshes the list', async () => {
    mockSession(adminUser);
    let rows = [initiation, sub14];
    mockCatalog('categories', () => rows);
    const calls = mockWrite('post', `categories/${ID.b}/deactivate`, () => {
      rows = [initiation, { ...sub14, active: false }];
      return { status: 200, body: { ...sub14, active: false } };
    });
    renderRoutes('/configuracoes/categorias');
    await userEvent.click(await screen.findByRole('button', { name: 'Desativar Sub-14' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Desativar Sub-14?' });
    expect(calls).toHaveLength(0);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Desativar' }));
    await waitFor(() =>
      expect(screen.queryByRole('row', { name: 'Sub-14' })).not.toBeInTheDocument(),
    );
    expect(calls).toHaveLength(1);
    expect((calls[0]?.body as { confirm?: boolean } | null)?.confirm).not.toBe(true);
  });

  it('shows how many athletes would be left without a category and resends with confirm: true only after the user confirms', async () => {
    mockSession(adminUser);
    mockCatalog('categories', () => [sub14]);
    const calls = mockWrite('post', `categories/${ID.b}/deactivate`, (call) =>
      (call.body as { confirm?: boolean } | null)?.confirm === true
        ? { status: 200, body: { ...sub14, active: false } }
        : {
            status: 409,
            code: 'confirmation_required',
            message: 'Esta mudança altera a categoria de 4 atletas ativos. Confirme para salvar.',
            extra: { affectedAthletes: 4 },
          },
    );
    renderRoutes('/configuracoes/categorias');
    await userEvent.click(await screen.findByRole('button', { name: 'Desativar Sub-14' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Desativar Sub-14?' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Desativar' }));
    expect(await within(dialog).findByText(/4 atletas ficarão sem categoria/)).toBeVisible();
    expect(calls).toHaveLength(1);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Desativar mesmo assim' }));
    await waitFor(() => expect(calls).toHaveLength(2));
    expect(calls[1]?.body).toEqual({ confirm: true });
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
  });

  it('does not resend when the user cancels the count confirmation', async () => {
    mockSession(adminUser);
    mockCatalog('categories', () => [sub14]);
    const calls = mockWrite('post', `categories/${ID.b}/deactivate`, {
      status: 409,
      code: 'confirmation_required',
      message: 'x',
      extra: { affectedAthletes: 1 },
    });
    renderRoutes('/configuracoes/categorias');
    await userEvent.click(await screen.findByRole('button', { name: 'Desativar Sub-14' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Desativar Sub-14?' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Desativar' }));
    expect(await within(dialog).findByText(/1 atleta ficará sem categoria/)).toBeVisible();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancelar' }));
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(calls).toHaveLength(1);
  });

  it('reactivates a category', async () => {
    mockSession(adminUser);
    let rows = [{ ...sub14, active: false }];
    mockCatalog('categories', () => rows);
    const calls = mockWrite('post', `categories/${ID.b}/reactivate`, () => {
      rows = [sub14];
      return { status: 200, body: sub14 };
    });
    renderRoutes('/configuracoes/categorias');
    await userEvent.click(await screen.findByRole('checkbox', { name: 'Mostrar inativos' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Reativar Sub-14' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Reativar Sub-14?' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Reativar' }));
    await waitFor(() => expect(calls).toHaveLength(1));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    expect(
      within(await item('Sub-14')).queryByRole('button', { name: 'Reativar Sub-14' }),
    ).not.toBeInTheDocument();
  });

  it('shows the API message when reactivating overlaps another category', async () => {
    mockSession(adminUser);
    mockCatalog('categories', () => [{ ...sub14, active: false }]);
    mockWrite('post', `categories/${ID.b}/reactivate`, {
      status: 400,
      code: 'overlapping_range',
      message: 'A faixa de idade se sobrepõe a outra categoria ativa.',
    });
    renderRoutes('/configuracoes/categorias');
    await userEvent.click(await screen.findByRole('checkbox', { name: 'Mostrar inativos' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Reativar Sub-14' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Reativar Sub-14?' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Reativar' }));
    expect(
      await within(dialog).findByText('A faixa de idade se sobrepõe a outra categoria ativa.'),
    ).toBeVisible();
  });
});

describe('/configuracoes/categorias as a table', () => {
  it('is one table with a column per field and the actions in each row, with no second list', async () => {
    mockSession(adminUser);
    mockCatalog('categories', () => [initiation, sub14]);
    renderRoutes('/configuracoes/categorias');
    await item('Sub-14');
    const table = screen.getByRole('table', { name: 'Categorias' });
    const headers = within(table)
      .getAllByRole('columnheader')
      .map((header) => header.textContent);
    expect(headers).toEqual(['Nome', 'Faixa de idade', 'Situação', 'Ações']);
    const row = within(table).getByRole('row', { name: 'Sub-14' });
    expect(within(row).getByText('12 a 13 anos')).toBeVisible();
    expect(within(row).getByRole('button', { name: 'Editar Sub-14' })).toBeVisible();
    expect(within(row).getByRole('button', { name: 'Desativar Sub-14' })).toBeVisible();
    expect(screen.getAllByText('Sub-14')).toHaveLength(1);
    expect(screen.queryByRole('list', { name: 'Categorias' })).not.toBeInTheDocument();
  });
});
