import { fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { adminUser, coachUser, errorBody, mockSession } from '@/test/api-mocks';
import { server } from '@/test/msw-server';
import { renderRoutes } from '@/test/render-routes';
import { pick } from '@/test/select';

const grant = {
  id: 12,
  createdAt: '2026-05-10T12:00:00.000Z',
  action: 'role.grant',
  entity: 'user',
  entityId: '22222222-2222-4222-8222-222222222222',
  actor: { userId: 'user-admin', fullName: 'Ana Administradora' },
  ip: '203.0.113.9',
  changes: [{ field: 'role', kind: 'changed', before: null, after: 'coach' }],
};

const sensitive = {
  id: 11,
  createdAt: '2026-05-09T12:00:00.000Z',
  action: 'person.update',
  entity: 'person',
  entityId: '33333333-3333-4333-8333-333333333333',
  actor: null,
  ip: null,
  changes: [
    { field: 'allergies', kind: 'redacted' },
    { field: 'fullName', kind: 'changed', before: 'Maria Silva', after: 'Maria Souza' },
  ],
};

const LONG_LINK = `https://exemplo.example/${'a'.repeat(120)}`;
const longComment = `Primeira linha do comentário.\n${LONG_LINK}\nÚltima linha.`;

const commentEdit = {
  id: 13,
  createdAt: '2026-05-11T12:00:00.000Z',
  action: 'feedback_comment.update',
  entity: 'feedback_comment',
  entityId: '44444444-4444-4444-8444-444444444444',
  actor: { userId: 'user-admin', fullName: 'Ana Administradora' },
  ip: null,
  changes: [{ field: 'body', kind: 'changed', before: 'Curto.', after: longComment }],
};

const users = {
  users: [
    {
      id: 'user-admin',
      personId: 'person-admin',
      fullName: 'Ana Administradora',
      email: 'ana@example.com',
      status: 'active',
      roles: ['admin'],
      createdAt: '2026-01-01T00:00:00.000Z',
      lastLoginAt: null,
    },
  ],
  page: 1,
  pageSize: 100,
  total: 1,
};

/** Answers the audit list from `pages` (one per call) and records every request URL. */
function mockAudit(pages: { entries: unknown[]; nextCursor: string | null }[]) {
  const urls: URL[] = [];
  let call = 0;
  server.use(
    http.get('*/api/users', () => HttpResponse.json(users)),
    http.get('*/api/audit-logs', ({ request }) => {
      urls.push(new URL(request.url));
      const page = pages[Math.min(call, pages.length - 1)];
      call += 1;
      return HttpResponse.json(page);
    }),
  );
  return urls;
}

/** Opens the detail dialog of the row with this action and returns it. */
async function openDetails(name: RegExp) {
  const row = await screen.findByRole('row', { name });
  await userEvent.click(within(row).getByRole('button'));
  return screen.getByRole('dialog', { name: 'Detalhes do registro' });
}

describe('/auditoria', () => {
  it('lists entries with the actor name, a pt-BR action and a Brasília date', async () => {
    mockSession(adminUser);
    mockAudit([{ entries: [grant], nextCursor: null }]);
    renderRoutes('/auditoria');
    expect(await screen.findByRole('heading', { name: 'Auditoria' })).toBeVisible();
    const item = await screen.findByRole('row', { name: /Papel concedido/ });
    expect(within(item).getByText('Ana Administradora')).toBeVisible();
    expect(within(item).getByText('10/05/2026 09:00')).toBeVisible();
    expect(within(item).getByText('Usuário')).toBeVisible();
  });

  it('shows Antes and Depois for each changed field, with "vazio" for a missing side', async () => {
    mockSession(adminUser);
    mockAudit([{ entries: [{ ...grant, action: 'user.update' }], nextCursor: null }]);
    renderRoutes('/auditoria');
    const dialog = await openDetails(/E-mail de login corrigido/);
    expect(within(dialog).getByText('Antes')).toBeVisible();
    expect(within(dialog).getByText('Depois')).toBeVisible();
    expect(within(dialog).getByText('vazio')).toBeVisible();
    expect(within(dialog).getByText('Treinador(a)')).toBeVisible();
  });

  it('shows a sensitive field as "Dado protegido", and a system actor as "Sistema"', async () => {
    mockSession(adminUser);
    mockAudit([{ entries: [sensitive], nextCursor: null }]);
    renderRoutes('/auditoria');
    const dialog = await openDetails(/Pessoa atualizada/);
    expect(within(dialog).getByText('Alergias')).toBeVisible();
    expect(within(dialog).getByText('Dado protegido')).toBeVisible();
    expect(within(dialog).getByText('Maria Silva')).toBeVisible();
    expect(within(dialog).getByText('Sistema')).toBeVisible();
  });

  it('labels a comment edit in pt-BR: the action, the entity and the body field as "Texto"', async () => {
    mockSession(adminUser);
    mockAudit([{ entries: [commentEdit], nextCursor: null }]);
    renderRoutes('/auditoria');
    const dialog = await openDetails(/Comentário de treino editado/);
    expect(within(dialog).getByText('Comentário de treino')).toBeVisible();
    expect(within(dialog).getByText('Texto')).toBeVisible();
    expect(within(dialog).queryByText('body')).not.toBeInTheDocument();
  });

  it('keeps the line breaks of a long comment and lets its long link wrap inside the entry', async () => {
    mockSession(adminUser);
    mockAudit([{ entries: [commentEdit], nextCursor: null }]);
    renderRoutes('/auditoria');
    const dialog = await openDetails(/Comentário de treino editado/);
    const value = within(dialog).getByText(/Primeira linha do comentário\./);
    expect(value.textContent).toBe(longComment);
    expect(value).toHaveClass('whitespace-pre-wrap');
    expect(value).toHaveClass('[overflow-wrap:anywhere]');
    expect(within(dialog).getByText(LONG_LINK.slice(0, 60), { exact: false })).toBeVisible();
  });

  it('sends the chosen filters to the API and refetches', async () => {
    mockSession(adminUser);
    const urls = mockAudit([{ entries: [grant], nextCursor: null }]);
    renderRoutes('/auditoria');
    await screen.findByRole('row', { name: /Papel concedido/ });
    expect(urls[0]!.searchParams.get('action')).toBeNull();

    await pick(userEvent, screen.getByLabelText('Ação'), 'Papel concedido');
    await pick(userEvent, screen.getByLabelText('Entidade'), 'Usuário');
    await userEvent.type(screen.getByRole('combobox', { name: 'Autor' }), 'Ana');
    await userEvent.click(await screen.findByRole('option', { name: /Ana Administradora/ }));
    fireEvent.change(screen.getByLabelText('De'), { target: { value: '2026-05-01' } });
    fireEvent.change(screen.getByLabelText('Até'), { target: { value: '2026-05-31' } });

    await screen.findByRole('row', { name: /Papel concedido/ });
    const last = urls[urls.length - 1]!;
    expect(last.searchParams.get('action')).toBe('role.grant');
    expect(last.searchParams.get('entity')).toBe('user');
    expect(last.searchParams.get('actor')).toBe('user-admin');
    expect(last.searchParams.get('from')).toBe('2026-05-01');
    expect(last.searchParams.get('to')).toBe('2026-05-31');
  });

  it('loads the next page with the cursor and appends it', async () => {
    mockSession(adminUser);
    const urls = mockAudit([
      { entries: [grant], nextCursor: 'MTE' },
      { entries: [sensitive], nextCursor: null },
    ]);
    renderRoutes('/auditoria');
    await screen.findByRole('row', { name: /Papel concedido/ });
    await userEvent.click(screen.getByRole('button', { name: 'Carregar mais' }));
    expect(await screen.findByRole('row', { name: /Pessoa atualizada/ })).toBeVisible();
    expect(screen.getByRole('row', { name: /Papel concedido/ })).toBeVisible();
    expect(urls[1]!.searchParams.get('cursor')).toBe('MTE');
    expect(screen.queryByRole('button', { name: 'Carregar mais' })).not.toBeInTheDocument();
  });

  it('offers the CSV as a same-origin download link carrying the filters', async () => {
    mockSession(adminUser);
    mockAudit([{ entries: [grant], nextCursor: null }]);
    renderRoutes('/auditoria');
    await screen.findByRole('row', { name: /Papel concedido/ });
    const link = screen.getByRole('link', { name: 'Baixar CSV' });
    expect(link).toHaveAttribute('href', '/api/audit-logs/export');
    expect(link).toHaveAttribute('download');

    await pick(userEvent, screen.getByLabelText('Ação'), 'Papel concedido');
    fireEvent.change(screen.getByLabelText('De'), { target: { value: '2026-05-01' } });
    const filtered = screen.getByRole('link', { name: 'Baixar CSV' });
    const href = new URL(filtered.getAttribute('href')!, 'http://localhost');
    expect(href.pathname).toBe('/api/audit-logs/export');
    expect(href.searchParams.get('action')).toBe('role.grant');
    expect(href.searchParams.get('from')).toBe('2026-05-01');
  });

  it('disables the CSV link while the period is invalid and enables it again when fixed', async () => {
    mockSession(adminUser);
    mockAudit([{ entries: [grant], nextCursor: null }]);
    renderRoutes('/auditoria');
    await screen.findByRole('row', { name: /Papel concedido/ });

    fireEvent.change(screen.getByLabelText('De'), { target: { value: '2026-05-31' } });
    fireEvent.change(screen.getByLabelText('Até'), { target: { value: '2026-05-01' } });
    const disabled = screen.getByRole('link', { name: 'Baixar CSV' });
    expect(disabled).toHaveAttribute('aria-disabled', 'true');
    expect(disabled).not.toHaveAttribute('href');
    expect(disabled).not.toHaveAttribute('download');

    fireEvent.change(screen.getByLabelText('Até'), { target: { value: '2026-06-30' } });
    const enabled = screen.getByRole('link', { name: 'Baixar CSV' });
    expect(enabled).not.toHaveAttribute('aria-disabled', 'true');
    expect(enabled).toHaveAttribute('href');
    expect(new URL(enabled.getAttribute('href')!, 'http://localhost').searchParams.get('to')).toBe(
      '2026-06-30',
    );
  });

  it('shows an empty state when nothing matches', async () => {
    mockSession(adminUser);
    mockAudit([{ entries: [], nextCursor: null }]);
    renderRoutes('/auditoria');
    expect(await screen.findByText('Nenhum registro de auditoria ainda.')).toBeVisible();
  });

  it('says nothing matches the filters and "Limpar filtros" resets all of them', async () => {
    mockSession(adminUser);
    const urls = mockAudit([{ entries: [], nextCursor: null }]);
    renderRoutes('/auditoria');
    await screen.findByText('Nenhum registro de auditoria ainda.');

    await pick(userEvent, screen.getByLabelText('Ação'), 'Papel concedido');
    await pick(userEvent, screen.getByLabelText('Entidade'), 'Usuário');
    fireEvent.change(screen.getByLabelText('De'), { target: { value: '2026-05-01' } });
    expect(await screen.findByText('Nenhum resultado para os filtros aplicados.')).toBeVisible();

    await userEvent.click(screen.getByRole('button', { name: 'Limpar filtros' }));

    expect(await screen.findByText('Nenhum registro de auditoria ainda.')).toBeVisible();
    expect(screen.getByLabelText('Ação')).toHaveValue('');
    expect(screen.getByLabelText('Entidade')).toHaveValue('');
    expect(screen.getByLabelText('De')).toHaveValue('');
    const last = urls.at(-1)!.searchParams;
    expect([last.get('action'), last.get('entity'), last.get('from')]).toEqual([null, null, null]);
  });

  it('shows an error with a retry when the list fails', async () => {
    mockSession(adminUser);
    server.use(
      http.get('*/api/users', () => HttpResponse.json(users)),
      http.get('*/api/audit-logs', () =>
        HttpResponse.json(errorBody('internal_error', 'Erro interno.'), { status: 500 }),
      ),
    );
    renderRoutes('/auditoria');
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Não foi possível carregar a auditoria.',
    );
    mockAudit([{ entries: [grant], nextCursor: null }]);
    await userEvent.click(screen.getByRole('button', { name: 'Tentar novamente' }));
    expect(await screen.findByRole('row', { name: /Papel concedido/ })).toBeVisible();
  });

  it('tells a non-admin they have no access and never asks for the report', async () => {
    mockSession(coachUser);
    const urls = mockAudit([{ entries: [grant], nextCursor: null }]);
    renderRoutes('/auditoria');
    expect(await screen.findByText('Você não tem permissão para ver esta página.')).toBeVisible();
    expect(urls).toHaveLength(0);
    expect(screen.queryByRole('link', { name: 'Baixar CSV' })).not.toBeInTheDocument();
  });

  it('shows the same message when the API answers 403', async () => {
    mockSession(adminUser);
    server.use(
      http.get('*/api/users', () => HttpResponse.json(users)),
      http.get('*/api/audit-logs', () =>
        HttpResponse.json(errorBody('forbidden', 'Você não tem permissão para isso.'), {
          status: 403,
        }),
      ),
    );
    renderRoutes('/auditoria');
    expect(await screen.findByText('Você não tem permissão para ver esta página.')).toBeVisible();
  });
});

describe('/auditoria field names of events and competition settings', () => {
  const LABELS: Record<string, string> = {
    title: 'Título',
    type: 'Tipo',
    access: 'Acesso',
    startsAt: 'Início',
    endsAt: 'Término',
    location: 'Local',
    city: 'Cidade',
    state: 'UF',
    level: 'Nível',
    organizerName: 'Organizador',
    description: 'Descrição',
    infoUrl: 'Link de informações',
    resultsUrl: 'Link de resultados',
    showOnWebsite: 'Mostrar no site',
    countsForAttendance: 'Conta na frequência',
    requiresTravelAuthorization: 'Exige autorização de viagem',
    authorizationTemplateFileId: 'Modelo de autorização de viagem',
    cancelledAt: 'Cancelado em',
    cancelReason: 'Motivo do cancelamento',
    categoryIds: 'Categorias',
    cbatClubCode: 'Código do clube na CBAt',
    cbatClubAcronym: 'Sigla do clube na CBAt',
    travelAuthorizationTemplateFileId: 'Modelo padrão de autorização de viagem',
  };

  it('names every field in pt-BR', async () => {
    mockSession(adminUser);
    const changes = Object.keys(LABELS).map((field) => ({
      field,
      kind: 'changed',
      before: null,
      after: '1',
    }));
    mockAudit([
      {
        entries: [{ ...grant, action: 'event.update', entity: 'event', changes }],
        nextCursor: null,
      },
    ]);
    renderRoutes('/auditoria');
    const dialog = await openDetails(/Evento atualizado/);
    for (const [field, label] of Object.entries(LABELS)) {
      expect(within(dialog).getByRole('rowheader', { name: label })).toBeVisible();
      expect(within(dialog).queryByText(field)).toBeNull();
    }
  });
});
