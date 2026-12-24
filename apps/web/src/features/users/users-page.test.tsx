import { STORED_ROLES } from '@escolinha/shared';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { adminUser, coachUser, errorBody, mockSession } from '@/test/api-mocks';
import { roleLabels } from './labels';
import { deferred } from '@/test/deferred';
import { server } from '@/test/msw-server';
import { inToasts, renderRoutes } from '@/test/render-routes';
import { pick } from '@/test/select';

const ID = {
  ana: '11111111-1111-4111-8111-111111111111',
  caio: '22222222-2222-4222-8222-222222222222',
  rita: '33333333-3333-4333-8333-333333333333',
  davi: '44444444-4444-4444-8444-444444444444',
};

function user(id: string, fullName: string, status: string, roles: string[], email: string) {
  return {
    id,
    personId: `person-${id}`,
    fullName,
    email,
    status,
    roles,
    createdAt: '2026-01-01T00:00:00.000Z',
    lastLoginAt: null,
  };
}

const ana = user(ID.ana, 'Ana Administradora', 'active', ['admin'], 'ana@example.com');
const caio = user(ID.caio, 'Caio Treinador', 'active', ['coach'], 'caio@example.com');
const rita = user(ID.rita, 'Rita Convidada', 'invited', ['management'], 'rita@example.com');
const davi = user(ID.davi, 'Davi Inativo', 'inactive', ['coach'], 'davi@example.com');

interface Recorded {
  method: string;
  url: URL;
  body: unknown;
}

async function recordOf(request: Request): Promise<Recorded> {
  const text = await request.clone().text();
  return {
    method: request.method,
    url: new URL(request.url),
    body: text ? (JSON.parse(text) as unknown) : null,
  };
}

/** Answers `GET /users` with `users` and records every request. */
function mockUsers(users = [ana, caio, rita, davi], total = users.length) {
  const calls: Recorded[] = [];
  server.use(
    http.get('*/api/users', async ({ request }) => {
      calls.push(await recordOf(request));
      return HttpResponse.json({ users, page: 1, pageSize: 25, total });
    }),
  );
  return calls;
}

/** Makes one write endpoint answer as given and records its requests. */
function mockWrite(
  method: 'post' | 'patch' | 'put',
  path: string,
  response: { status: number; code?: string; message?: string; body?: Record<string, unknown> },
) {
  const calls: Recorded[] = [];
  server.use(
    http[method](`*/api/users${path}`, async ({ request }) => {
      calls.push(await recordOf(request));
      if (response.code) {
        return HttpResponse.json(errorBody(response.code, response.message ?? ''), {
          status: response.status,
        });
      }
      if (response.status === 204) return new HttpResponse(null, { status: 204 });
      return HttpResponse.json(response.body, { status: response.status });
    }),
  );
  return calls;
}

function item(name: string) {
  return screen.findByRole('row', { name });
}

describe('/usuarios list', () => {
  it('lists users with a pt-BR status badge and role labels', async () => {
    mockSession(adminUser);
    mockUsers();
    renderRoutes('/usuarios');
    expect(await screen.findByRole('heading', { name: 'Usuários' })).toBeVisible();
    const ritaItem = await item('Rita Convidada');
    expect(within(ritaItem).getByText('Convidado')).toBeVisible();
    expect(within(ritaItem).getByText('Gestão')).toBeVisible();
    expect(within(ritaItem).getByText('rita@example.com')).toBeVisible();
    expect(within(await item('Ana Administradora')).getByText('Ativo')).toBeVisible();
    expect(within(await item('Ana Administradora')).getByText('Administrador(a)')).toBeVisible();
    expect(within(await item('Davi Inativo')).getByText('Inativo')).toBeVisible();
    expect(within(await item('Caio Treinador')).getByText('Treinador(a)')).toBeVisible();
  });

  it('is a table with Nome, E-mail, Papéis, Situação and Ações columns', async () => {
    mockSession(adminUser);
    mockUsers();
    renderRoutes('/usuarios');
    const table = await screen.findByRole('table', { name: 'Usuários' });
    const names = within(table)
      .getAllByRole('columnheader')
      .map((header) => header.textContent);
    expect(names).toEqual(['Nome', 'E-mail', 'Papéis', 'Situação', 'Ações']);
  });

  it('gives the icon actions our tooltip, never the native one', async () => {
    mockSession(adminUser);
    mockUsers();
    renderRoutes('/usuarios');
    const row = await item('Rita Convidada');
    const user = userEvent.setup();
    const edit = within(row).getByRole('button', { name: 'Editar dados de Rita Convidada' });
    while (document.activeElement !== edit) await user.tab();
    expect(screen.getByRole('tooltip')).toHaveTextContent('Editar dados');
    expect(document.querySelector('[title]')).toBeNull();
  });

  it('puts "Novo usuário" in the page header and "Limpar filtros" in the filter bar once a filter is set', async () => {
    mockSession(adminUser);
    mockUsers();
    renderRoutes('/usuarios');
    await item('Ana Administradora');
    const header = screen.getByRole('group', { name: 'Usuários' });
    expect(within(header).getByRole('button', { name: 'Novo usuário' })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Limpar filtros' })).not.toBeInTheDocument();

    const search = screen.getByLabelText('Buscar por nome ou e-mail');
    await userEvent.type(search, 'ana');
    await userEvent.click(await screen.findByRole('button', { name: 'Limpar filtros' }));
    expect(search).toHaveValue('');
    expect(screen.queryByRole('button', { name: 'Limpar filtros' })).not.toBeInTheDocument();
  });

  it('keeps the one invite action in the title row when no user exists', async () => {
    mockSession(adminUser);
    mockUsers([]);
    renderRoutes('/usuarios');
    expect(await screen.findByText('Nenhum usuário ainda.')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Novo usuário' })).toBeVisible();
  });

  it('says nothing matches the filters and "Limpar filtros" resets search, role and status', async () => {
    mockSession(adminUser);
    const calls = mockUsers([]);
    renderRoutes('/usuarios');
    await screen.findByText('Nenhum usuário ainda.');

    const search = screen.getByLabelText('Buscar por nome ou e-mail');
    await userEvent.type(search, 'zzz');
    await pick(userEvent, screen.getByLabelText('Papel'), 'Gestão');
    await pick(userEvent, screen.getByLabelText('Situação'), 'Convidado');
    expect(await screen.findByText('Nenhum resultado para os filtros aplicados.')).toBeVisible();
    expect(screen.queryByText('Nenhum usuário ainda.')).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Limpar filtros' }));

    expect(search).toHaveValue('');
    expect(screen.getByLabelText('Papel')).toHaveValue('');
    expect(screen.getByLabelText('Situação')).toHaveValue('');
    expect(await screen.findByText('Nenhum usuário ainda.')).toBeVisible();
    await waitFor(() => {
      const last = calls[calls.length - 1]!.url.searchParams;
      expect(last.get('search')).toBeNull();
      expect(last.get('role')).toBeNull();
      expect(last.get('status')).toBeNull();
    });
  });

  it('shows an error state with a retry button', async () => {
    mockSession(adminUser);
    server.use(
      http.get('*/api/users', () =>
        HttpResponse.json(errorBody('internal_error', 'Erro interno.'), { status: 500 }),
      ),
    );
    renderRoutes('/usuarios');
    expect(await screen.findByText('Não foi possível carregar os usuários.')).toBeVisible();
    mockUsers();
    await userEvent.click(screen.getByRole('button', { name: 'Tentar novamente' }));
    expect(await item('Ana Administradora')).toBeVisible();
  });

  it('shows "Você não tem permissão" when the API answers 403', async () => {
    mockSession(adminUser);
    server.use(
      http.get('*/api/users', () =>
        HttpResponse.json(errorBody('forbidden', 'Você não tem permissão.'), { status: 403 }),
      ),
    );
    renderRoutes('/usuarios');
    expect(await screen.findByText('Você não tem permissão.')).toBeVisible();
  });

  it('sends the search text, the role filter and the status filter to the API', async () => {
    mockSession(adminUser);
    const calls = mockUsers();
    renderRoutes('/usuarios');
    await item('Ana Administradora');
    expect(calls[0]!.url.searchParams.get('search')).toBeNull();

    await userEvent.type(screen.getByLabelText('Buscar por nome ou e-mail'), 'rita');
    await pick(userEvent, screen.getByLabelText('Papel'), 'Gestão');
    await pick(userEvent, screen.getByLabelText('Situação'), 'Convidado');

    await waitFor(() => {
      const last = calls[calls.length - 1]!.url.searchParams;
      expect(last.get('search')).toBe('rita');
      expect(last.get('role')).toBe('management');
      expect(last.get('status')).toBe('invited');
      expect(last.get('page')).toBe('1');
    });
  });

  it('clears the search with the "Limpar" button and lists everyone again', async () => {
    mockSession(adminUser);
    const calls = mockUsers();
    renderRoutes('/usuarios');
    await item('Ana Administradora');

    const search = screen.getByLabelText('Buscar por nome ou e-mail');
    await userEvent.type(search, 'rita');
    await userEvent.click(await screen.findByRole('button', { name: 'Limpar' }));

    expect(search).toHaveValue('');
    expect(search).toHaveFocus();
    await waitFor(() => {
      expect(calls[calls.length - 1]!.url.searchParams.get('search')).toBeNull();
    });
  });

  it('pages through the results', async () => {
    mockSession(adminUser);
    const calls = mockUsers([ana, caio], 40);
    renderRoutes('/usuarios');
    await item('Ana Administradora');
    expect(screen.getByText('Página 1 de 2')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Anterior' })).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: 'Próxima' }));
    await waitFor(() => expect(calls[calls.length - 1]!.url.searchParams.get('page')).toBe('2'));
  });
});

describe('/usuarios filters and paging', () => {
  it.each([
    ['role', 'Papel', 'Gestão'],
    ['status', 'Situação', 'Convidado'],
  ])('goes back to page 1 when the %s filter changes', async (_name, label, option) => {
    mockSession(adminUser);
    const calls = mockUsers([ana, caio], 80);
    renderRoutes('/usuarios');
    await item('Ana Administradora');
    await userEvent.click(screen.getByRole('button', { name: 'Próxima' }));
    await waitFor(() => expect(calls[calls.length - 1]!.url.searchParams.get('page')).toBe('2'));
    expect(await screen.findByText('Página 2 de 4')).toBeVisible();

    await pick(userEvent, screen.getByLabelText(label), option);

    await waitFor(() => expect(calls[calls.length - 1]!.url.searchParams.get('page')).toBe('1'));
    expect(await screen.findByText('Página 1 de 4')).toBeVisible();
  });
});

describe('/usuarios access', () => {
  it('shows the no-access state to a non-admin and never asks for the list', async () => {
    mockSession(coachUser);
    const calls = mockUsers();
    renderRoutes('/usuarios');
    expect(await screen.findByText('Você não tem permissão para ver esta página.')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Novo usuário' })).not.toBeInTheDocument();
    expect(calls).toHaveLength(0);
  });
});

describe('invite dialog', () => {
  it('lists the role checkboxes in the order of the shared STORED_ROLES', async () => {
    mockSession(adminUser);
    mockUsers();
    renderRoutes('/usuarios');
    await item('Ana Administradora');
    await userEvent.click(screen.getByRole('button', { name: 'Novo usuário' }));
    const dialog = await screen.findByRole('dialog', { name: 'Convidar usuário' });
    const names = within(dialog)
      .getAllByRole('checkbox')
      .map((box) => box.closest('label')?.textContent?.trim());
    expect(names).toEqual(STORED_ROLES.map((role) => roleLabels[role]));
  });

  it('sends name, email and roles, then closes and refreshes the list', async () => {
    mockSession(adminUser);
    const list = mockUsers();
    const created = mockWrite('post', '', { status: 201, body: rita });
    renderRoutes('/usuarios');
    await item('Ana Administradora');

    const opener = screen.getByRole('button', { name: 'Novo usuário' });
    await userEvent.click(opener);
    const dialog = await screen.findByRole('dialog', { name: 'Convidar usuário' });
    await waitFor(() => expect(dialog).toContainElement(document.activeElement as HTMLElement));

    await userEvent.type(within(dialog).getByLabelText('Nome completo'), 'Rita Convidada');
    await userEvent.type(within(dialog).getByLabelText('E-mail'), 'rita@example.com');
    await userEvent.click(within(dialog).getByRole('checkbox', { name: 'Gestão' }));
    await userEvent.click(within(dialog).getByRole('checkbox', { name: 'Treinador(a)' }));
    const before = list.length;
    await userEvent.click(within(dialog).getByRole('button', { name: 'Enviar convite' }));

    await waitFor(() => expect(created).toHaveLength(1));
    expect(created[0]!.body).toEqual({
      fullName: 'Rita Convidada',
      email: 'rita@example.com',
      roles: ['management', 'coach'],
    });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await waitFor(() => expect(list.length).toBeGreaterThan(before));
    expect(opener).toHaveFocus();
    expect(await inToasts().findByRole('status')).toHaveTextContent(
      'Convite enviado para Rita Convidada.',
    );
  });

  it('shows the API message for email_taken and keeps what was typed', async () => {
    mockSession(adminUser);
    mockUsers();
    mockWrite('post', '', {
      status: 409,
      code: 'email_taken',
      message: 'Já existe um usuário com este e-mail.',
    });
    renderRoutes('/usuarios');
    await item('Ana Administradora');
    await userEvent.click(screen.getByRole('button', { name: 'Novo usuário' }));
    const dialog = await screen.findByRole('dialog', { name: 'Convidar usuário' });
    await userEvent.type(within(dialog).getByLabelText('Nome completo'), 'Rita');
    await userEvent.type(within(dialog).getByLabelText('E-mail'), 'ana@example.com');
    await userEvent.click(within(dialog).getByRole('checkbox', { name: 'Gestão' }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Enviar convite' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'Já existe um usuário com este e-mail.',
    );
    expect(within(dialog).getByLabelText('E-mail')).toHaveValue('ana@example.com');
  });

  it('asks for a name, an email and at least one role before sending', async () => {
    mockSession(adminUser);
    mockUsers();
    const created = mockWrite('post', '', { status: 201, body: rita });
    renderRoutes('/usuarios');
    await item('Ana Administradora');
    await userEvent.click(screen.getByRole('button', { name: 'Novo usuário' }));
    const dialog = await screen.findByRole('dialog', { name: 'Convidar usuário' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Enviar convite' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Informe o nome completo.');
    expect(created).toHaveLength(0);
  });

  it('closes with Escape and with Cancelar', async () => {
    mockSession(adminUser);
    mockUsers();
    renderRoutes('/usuarios');
    await item('Ana Administradora');
    await userEvent.click(screen.getByRole('button', { name: 'Novo usuário' }));
    await screen.findByRole('dialog', { name: 'Convidar usuário' });
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await userEvent.click(screen.getByRole('button', { name: 'Novo usuário' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Cancelar' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });
});

describe('dialog keyboard handling after a failed submit', () => {
  async function openFailedInvite() {
    mockSession(adminUser);
    mockUsers();
    mockWrite('post', '', {
      status: 409,
      code: 'email_taken',
      message: 'Já existe um usuário com este e-mail.',
    });
    renderRoutes('/usuarios');
    await item('Ana Administradora');
    const opener = screen.getByRole('button', { name: 'Novo usuário' });
    await userEvent.click(opener);
    const dialog = await screen.findByRole('dialog', { name: 'Convidar usuário' });
    await userEvent.type(within(dialog).getByLabelText('Nome completo'), 'Rita');
    await userEvent.type(within(dialog).getByLabelText('E-mail'), 'ana@example.com');
    await userEvent.click(within(dialog).getByRole('checkbox', { name: 'Gestão' }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Enviar convite' }));
    await within(dialog).findByRole('alert');
    // The disabled submit button drops focus to the body in a real browser.
    (document.activeElement as HTMLElement).blur();
    expect(document.activeElement).toBe(document.body);
    return { opener, dialog };
  }

  it('still closes with Escape and returns focus to the opener when focus is on the body', async () => {
    const { opener } = await openFailedInvite();
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(opener).toHaveFocus();
  });

  it('moves focus back into the dialog on Tab when focus is on the body', async () => {
    const { dialog } = await openFailedInvite();
    await userEvent.tab();
    expect(dialog).toContainElement(document.activeElement as HTMLElement);
  });
});

describe('edit name and email', () => {
  it('lets an admin edit the name but keeps the email locked for an active user', async () => {
    mockSession(adminUser);
    mockUsers();
    const patch = mockWrite('patch', `/${ID.caio}`, {
      status: 200,
      body: { ...caio, fullName: 'Caio Souza' },
    });
    renderRoutes('/usuarios');
    await userEvent.click(
      within(await item('Caio Treinador')).getByRole('button', { name: /Editar dados/ }),
    );
    const dialog = await screen.findByRole('dialog', { name: 'Editar dados' });
    expect(within(dialog).getByLabelText('E-mail')).toBeDisabled();
    const name = within(dialog).getByLabelText('Nome completo');
    await userEvent.clear(name);
    await userEvent.type(name, 'Caio Souza');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(patch).toHaveLength(1));
    expect(patch[0]!.body).toEqual({ fullName: 'Caio Souza' });
    expect(await inToasts().findByRole('status')).toHaveTextContent(
      'Dados de Caio Souza atualizados.',
    );
  });

  it('lets an admin fix the email while the user is still invited', async () => {
    mockSession(adminUser);
    mockUsers();
    const patch = mockWrite('patch', `/${ID.rita}`, { status: 200, body: rita });
    renderRoutes('/usuarios');
    await userEvent.click(
      within(await item('Rita Convidada')).getByRole('button', { name: /Editar dados/ }),
    );
    const dialog = await screen.findByRole('dialog', { name: 'Editar dados' });
    const email = within(dialog).getByLabelText('E-mail');
    expect(email).toBeEnabled();
    await userEvent.clear(email);
    await userEvent.type(email, 'rita.nova@example.com');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(patch).toHaveLength(1));
    expect(patch[0]!.body).toEqual({ email: 'rita.nova@example.com' });
  });

  it('shows email_taken from the API when the new email is in use', async () => {
    mockSession(adminUser);
    mockUsers();
    mockWrite('patch', `/${ID.rita}`, {
      status: 409,
      code: 'email_taken',
      message: 'Já existe um usuário com este e-mail.',
    });
    renderRoutes('/usuarios');
    await userEvent.click(
      within(await item('Rita Convidada')).getByRole('button', { name: /Editar dados/ }),
    );
    const dialog = await screen.findByRole('dialog', { name: 'Editar dados' });
    const email = within(dialog).getByLabelText('E-mail');
    await userEvent.clear(email);
    await userEvent.type(email, 'ana@example.com');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Salvar' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'Já existe um usuário com este e-mail.',
    );
  });
});

describe('edit roles', () => {
  it('replaces the roles with the chosen ones', async () => {
    mockSession(adminUser);
    mockUsers();
    const put = mockWrite('put', `/${ID.caio}/roles`, { status: 200, body: caio });
    renderRoutes('/usuarios');
    await userEvent.click(
      within(await item('Caio Treinador')).getByRole('button', { name: /Editar papéis/ }),
    );
    const dialog = await screen.findByRole('dialog', { name: 'Editar papéis' });
    expect(within(dialog).getByRole('checkbox', { name: 'Treinador(a)' })).toBeChecked();
    await userEvent.click(within(dialog).getByRole('checkbox', { name: 'Gestão' }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(put).toHaveLength(1));
    expect(put[0]!.body).toEqual({ roles: ['management', 'coach'] });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(await inToasts().findByRole('status')).toHaveTextContent(
      'Papéis de Caio Treinador atualizados.',
    );
  });

  it('refuses to save with no role chosen and never calls the API', async () => {
    mockSession(adminUser);
    mockUsers();
    const put = mockWrite('put', `/${ID.caio}/roles`, { status: 200, body: caio });
    renderRoutes('/usuarios');
    await userEvent.click(
      within(await item('Caio Treinador')).getByRole('button', { name: /Editar papéis/ }),
    );
    const dialog = await screen.findByRole('dialog', { name: 'Editar papéis' });
    await userEvent.click(within(dialog).getByRole('checkbox', { name: 'Treinador(a)' }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Salvar' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'Escolha pelo menos um papel.',
    );
    expect(put).toHaveLength(0);
    expect(dialog).toBeVisible();
  });

  it.each([
    ['last_admin', 'O último administrador ativo não pode perder este papel.'],
    ['cannot_remove_own_admin', 'Você não pode remover seu próprio papel de administrador.'],
  ])('shows the %s guard message from the API', async (code, message) => {
    mockSession(adminUser);
    mockUsers();
    mockWrite('put', `/${ID.ana}/roles`, { status: 409, code, message });
    renderRoutes('/usuarios');
    await userEvent.click(
      within(await item('Ana Administradora')).getByRole('button', { name: /Editar papéis/ }),
    );
    const dialog = await screen.findByRole('dialog', { name: 'Editar papéis' });
    await userEvent.click(within(dialog).getByRole('checkbox', { name: 'Administrador(a)' }));
    await userEvent.click(within(dialog).getByRole('checkbox', { name: 'Gestão' }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Salvar' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(message);
    expect(dialog).toBeVisible();
  });
});

describe('deactivate and reactivate', () => {
  it('asks for confirmation naming the user before deactivating', async () => {
    mockSession(adminUser);
    const list = mockUsers();
    const post = mockWrite('post', `/${ID.caio}/deactivate`, { status: 200, body: caio });
    renderRoutes('/usuarios');
    await userEvent.click(
      within(await item('Caio Treinador')).getByRole('button', { name: /Desativar/ }),
    );
    const dialog = await screen.findByRole('alertdialog', { name: 'Desativar Caio Treinador?' });
    expect(post).toHaveLength(0);
    const before = list.length;
    await userEvent.click(within(dialog).getByRole('button', { name: 'Desativar' }));
    await waitFor(() => expect(post).toHaveLength(1));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    await waitFor(() => expect(list.length).toBeGreaterThan(before));
    expect(await inToasts().findByRole('status')).toHaveTextContent(
      'Caio Treinador foi desativado.',
    );
  });

  it('does nothing when the confirmation is cancelled', async () => {
    mockSession(adminUser);
    mockUsers();
    const post = mockWrite('post', `/${ID.caio}/deactivate`, { status: 200, body: caio });
    renderRoutes('/usuarios');
    await userEvent.click(
      within(await item('Caio Treinador')).getByRole('button', { name: /Desativar/ }),
    );
    const dialog = await screen.findByRole('alertdialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancelar' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    expect(post).toHaveLength(0);
  });

  it('shows cannot_deactivate_self from the API', async () => {
    mockSession(adminUser);
    mockUsers();
    mockWrite('post', `/${ID.ana}/deactivate`, {
      status: 409,
      code: 'cannot_deactivate_self',
      message: 'Você não pode desativar a sua própria conta.',
    });
    renderRoutes('/usuarios');
    await userEvent.click(
      within(await item('Ana Administradora')).getByRole('button', { name: /Desativar/ }),
    );
    const dialog = await screen.findByRole('alertdialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Desativar' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'Você não pode desativar a sua própria conta.',
    );
  });

  it('does not offer Desativar on the row of the logged-in admin, only on other rows', async () => {
    mockSession({ ...adminUser, id: ID.ana });
    mockUsers();
    renderRoutes('/usuarios');
    const own = await item('Ana Administradora');
    expect(within(own).queryByRole('button', { name: /Desativar/ })).not.toBeInTheDocument();
    expect(within(own).getByRole('button', { name: /Editar papéis/ })).toBeInTheDocument();
    const other = await item('Caio Treinador');
    expect(within(other).getByRole('button', { name: /Desativar/ })).toBeInTheDocument();
  });

  it('reactivates an inactive user after confirmation, and only offers it for inactive users', async () => {
    mockSession(adminUser);
    mockUsers();
    const post = mockWrite('post', `/${ID.davi}/reactivate`, { status: 200, body: davi });
    renderRoutes('/usuarios');
    const caioItem = await item('Caio Treinador');
    expect(within(caioItem).queryByRole('button', { name: /Reativar/ })).not.toBeInTheDocument();
    const daviItem = await item('Davi Inativo');
    expect(within(daviItem).queryByRole('button', { name: /Desativar/ })).not.toBeInTheDocument();
    await userEvent.click(within(daviItem).getByRole('button', { name: /Reativar/ }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Reativar Davi Inativo?' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Reativar' }));
    await waitFor(() => expect(post).toHaveLength(1));
    expect(await inToasts().findByRole('status')).toHaveTextContent('Davi Inativo foi reativado.');
  });
});

describe('resend invite', () => {
  it('is offered only to invited users and sends the invite again', async () => {
    mockSession(adminUser);
    mockUsers();
    const post = mockWrite('post', `/${ID.rita}/invite`, { status: 204 });
    renderRoutes('/usuarios');
    expect(
      within(await item('Caio Treinador')).queryByRole('button', { name: /Reenviar convite/ }),
    ).not.toBeInTheDocument();
    await userEvent.click(
      within(await item('Rita Convidada')).getByRole('button', { name: /Reenviar convite/ }),
    );
    await waitFor(() => expect(post).toHaveLength(1));
    expect(await inToasts().findByRole('status')).toHaveTextContent('Convite reenviado para Rita');
    // A toast, not a loose line between the filters and the list.
    expect(screen.getByRole('heading', { name: 'Usuários' }).parentElement).not.toHaveTextContent(
      'Convite reenviado',
    );
  });

  it('shows not_invited from the API', async () => {
    mockSession(adminUser);
    mockUsers();
    mockWrite('post', `/${ID.rita}/invite`, {
      status: 409,
      code: 'not_invited',
      message: 'Este usuário já aceitou o convite.',
    });
    renderRoutes('/usuarios');
    await userEvent.click(
      within(await item('Rita Convidada')).getByRole('button', { name: /Reenviar convite/ }),
    );
    expect(await inToasts().findByRole('alert')).toHaveTextContent(
      'Este usuário já aceitou o convite.',
    );
  });
});

describe('closing the status dialog while it saves', () => {
  it('shows the user deactivated after "Cancelar" was used while deactivating', async () => {
    mockSession(adminUser);
    let current = caio;
    server.use(
      http.get('*/api/users', () =>
        HttpResponse.json({ users: [ana, current], page: 1, pageSize: 25, total: 2 }),
      ),
    );
    const answer = deferred();
    const deactivated = { ...caio, status: 'inactive' };
    server.use(
      http.post(`*/api/users/${ID.caio}/deactivate`, async () => {
        await answer.promise;
        current = deactivated;
        return HttpResponse.json(deactivated);
      }),
    );
    renderRoutes('/usuarios');
    const user = userEvent.setup();
    await user.click(
      within(await item('Caio Treinador')).getByRole('button', { name: /Desativar/ }),
    );
    const dialog = await screen.findByRole('alertdialog', { name: 'Desativar Caio Treinador?' });
    await user.click(within(dialog).getByRole('button', { name: 'Desativar' }));
    await within(dialog).findByRole('button', { name: 'Enviando…' });
    await user.click(within(dialog).getByRole('button', { name: 'Cancelar' }));
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    answer.release();

    await waitFor(() =>
      expect(
        within(screen.getByRole('row', { name: 'Caio Treinador' })).getByText('Inativo'),
      ).toBeVisible(),
    );
  });
});
