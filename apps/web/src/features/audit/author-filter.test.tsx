import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { adminUser, errorBody, mockSession } from '@/test/api-mocks';
import { server } from '@/test/msw-server';
import { renderRoutes } from '@/test/render-routes';

const entry = {
  id: 1,
  createdAt: '2026-05-10T12:00:00.000Z',
  action: 'role.grant',
  entity: 'user',
  entityId: '22222222-2222-4222-8222-222222222222',
  actor: { userId: 'user-001', fullName: 'Usuário 001' },
  ip: null,
  changes: [],
};

/** 150 users: the 120th is the one a list capped at 100 can never show. */
const everyone = Array.from({ length: 150 }, (_, index) => {
  const number = String(index + 1).padStart(3, '0');
  return {
    id: `user-${number}`,
    personId: `person-${number}`,
    fullName: number === '120' ? 'Zélia Quirino' : `Usuário ${number}`,
    email: number === '120' ? 'zelia.quirino@example.com' : `usuario${number}@example.com`,
    status: 'active',
    roles: ['coach'],
    createdAt: '2026-01-01T00:00:00.000Z',
    lastLoginAt: null,
  };
});

/** Answers `GET /api/users` like the API: `search` over name or email, then `pageSize`. */
function userList(request: Request) {
  const url = new URL(request.url);
  const search = (url.searchParams.get('search') ?? '').toLowerCase();
  const pageSize = Number(url.searchParams.get('pageSize') ?? 25);
  const matching = everyone.filter(
    (user) =>
      user.fullName.toLowerCase().includes(search) || user.email.toLowerCase().includes(search),
  );
  return HttpResponse.json({
    users: matching.slice(0, pageSize),
    page: 1,
    pageSize,
    total: matching.length,
  });
}

/** The options of the open author list (the other filters are native selects with options too). */
async function authorOptions() {
  return within(await screen.findByRole('listbox', { name: 'Usuários encontrados' })).getAllByRole(
    'option',
  );
}

/** Records every users and audit request URL. */
function mockApi() {
  const userUrls: URL[] = [];
  const auditUrls: URL[] = [];
  server.use(
    http.get('*/api/users', ({ request }) => {
      userUrls.push(new URL(request.url));
      return userList(request);
    }),
    http.get('*/api/audit-logs', ({ request }) => {
      auditUrls.push(new URL(request.url));
      return HttpResponse.json({ entries: [entry], nextCursor: null });
    }),
  );
  return { userUrls, auditUrls };
}

async function openAuditPage() {
  mockSession(adminUser);
  renderRoutes('/auditoria');
  await screen.findByRole('listitem', { name: /Papel concedido/ });
  return screen.getByRole('combobox', { name: 'Autor' });
}

describe('/auditoria "Autor" filter', () => {
  it('finds an author beyond the first 100 by typing, and filters the report by their id', async () => {
    const { userUrls, auditUrls } = mockApi();
    const input = await openAuditPage();
    expect(auditUrls[0]!.searchParams.get('actor')).toBeNull();

    await userEvent.type(input, 'quirino');
    const option = await screen.findByRole('option', { name: /Zélia Quirino/ });
    expect(option).toHaveTextContent('zelia.quirino@example.com');
    expect(userUrls.at(-1)!.searchParams.get('search')).toBe('quirino');

    await userEvent.click(option);
    const chosen = screen.getByRole('group', { name: 'Autor selecionado' });
    expect(within(chosen).getByText('Zélia Quirino')).toBeVisible();
    await screen.findByRole('listitem', { name: /Papel concedido/ });
    expect(auditUrls.at(-1)!.searchParams.get('actor')).toBe('user-120');
  });

  it('finds an author by email', async () => {
    mockApi();
    const input = await openAuditPage();
    await userEvent.type(input, 'zelia.quirino@');
    expect(await screen.findByRole('option', { name: /Zélia Quirino/ })).toBeVisible();
  });

  it('waits for the typing to pause and for two letters before it asks for users', async () => {
    const { userUrls } = mockApi();
    const input = await openAuditPage();

    await userEvent.type(input, 'z');
    expect(await screen.findByText('Digite ao menos 2 letras para buscar.')).toBeVisible();
    expect(userUrls).toHaveLength(0);

    await userEvent.type(input, 'élia');
    await screen.findByRole('option', { name: /Zélia Quirino/ });
    expect(userUrls).toHaveLength(1);
    expect(userUrls[0]!.searchParams.get('search')).toBe('zélia');
    expect(Number(userUrls[0]!.searchParams.get('pageSize'))).toBeLessThanOrEqual(25);
  });

  it('shows a loading note while the users are on their way', async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    mockApi();
    server.use(
      http.get('*/api/users', async ({ request }) => {
        await gate;
        return userList(request);
      }),
    );
    const input = await openAuditPage();

    await userEvent.type(input, 'quirino');
    expect(await screen.findByText('Buscando usuários…')).toBeVisible();
    release();
    expect(await screen.findByRole('option', { name: /Zélia Quirino/ })).toBeVisible();
    expect(screen.queryByText('Buscando usuários…')).not.toBeInTheDocument();
  });

  it('says so when no user matches', async () => {
    mockApi();
    const input = await openAuditPage();
    await userEvent.type(input, 'nobody-has-this-name');
    expect(await screen.findByText('Nenhum usuário encontrado')).toBeVisible();
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });

  it('shows an error with a retry when the search fails', async () => {
    mockApi();
    server.use(
      http.get('*/api/users', () =>
        HttpResponse.json(errorBody('internal_error', 'Erro interno.'), { status: 500 }),
      ),
    );
    const input = await openAuditPage();

    await userEvent.type(input, 'quirino');
    expect(await screen.findByText('Não foi possível buscar os usuários.')).toBeVisible();

    server.use(http.get('*/api/users', ({ request }) => userList(request)));
    await userEvent.click(screen.getByRole('button', { name: 'Tentar novamente' }));
    expect(await screen.findByRole('option', { name: /Zélia Quirino/ })).toBeVisible();
  });

  it('keeps the chosen author on screen by name while the search text changes', async () => {
    mockApi();
    const input = await openAuditPage();
    await userEvent.type(input, 'quirino');
    await userEvent.click(await screen.findByRole('option', { name: /Zélia Quirino/ }));

    await userEvent.type(input, 'usuario00');
    await authorOptions();
    const chosen = screen.getByRole('group', { name: 'Autor selecionado' });
    expect(within(chosen).getByText('Zélia Quirino')).toBeVisible();
  });

  it('clears the author and drops the actor from the report request', async () => {
    const { auditUrls } = mockApi();
    const input = await openAuditPage();
    await userEvent.type(input, 'quirino');
    await userEvent.click(await screen.findByRole('option', { name: /Zélia Quirino/ }));
    await screen.findByRole('listitem', { name: /Papel concedido/ });
    expect(auditUrls.at(-1)!.searchParams.get('actor')).toBe('user-120');

    await userEvent.click(screen.getByRole('button', { name: 'Limpar autor: Zélia Quirino' }));
    expect(screen.queryByRole('group', { name: 'Autor selecionado' })).not.toBeInTheDocument();
    await screen.findByRole('listitem', { name: /Papel concedido/ });
    expect(auditUrls.at(-1)!.searchParams.get('actor')).toBeNull();
  });

  it('works from the keyboard: arrows move, Enter chooses, Escape closes', async () => {
    const { auditUrls } = mockApi();
    const input = await openAuditPage();

    await userEvent.type(input, 'usuario00');
    await authorOptions();
    expect(input).toHaveAttribute('aria-expanded', 'true');
    await userEvent.keyboard('{ArrowDown}{ArrowDown}');
    const second = (await authorOptions())[1]!;
    expect(second).toHaveAttribute('aria-selected', 'true');
    expect(input).toHaveAttribute('aria-activedescendant', second.id);

    await userEvent.keyboard('{Enter}');
    const chosen = screen.getByRole('group', { name: 'Autor selecionado' });
    expect(within(chosen).getByText('Usuário 002')).toBeVisible();
    await screen.findByRole('listitem', { name: /Papel concedido/ });
    expect(auditUrls.at(-1)!.searchParams.get('actor')).toBe('user-002');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();

    await userEvent.type(input, 'usuario01');
    await authorOptions();
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(input).toHaveAttribute('aria-expanded', 'false');
  });

  it('tells the admin when the list was cut, and labels the controls for a screen reader', async () => {
    mockApi();
    const input = await openAuditPage();
    expect(input).toHaveAttribute('autocomplete', 'off');

    await userEvent.type(input, 'usuario');
    const list = await screen.findByRole('listbox', { name: 'Usuários encontrados' });
    expect(input).toHaveAttribute('aria-controls', list.id);
    expect(screen.getByText('Há mais usuários. Digite mais letras para refinar.')).toBeVisible();
  });
});
