import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { adminUser, mockSession } from '@/test/api-mocks';
import { server } from '@/test/msw-server';
import { renderRoutes } from '@/test/render-routes';

const base = {
  id: 41,
  createdAt: '2026-05-10T12:00:00.000Z',
  action: 'person.update',
  entity: 'person',
  entityId: '33333333-3333-4333-8333-333333333333',
  actor: { userId: 'user-admin', fullName: 'Ana Administradora' },
  ip: '203.0.113.9' as string | null,
  changes: [] as unknown[],
};

const changed = (field: string, before: unknown, after: unknown) => ({
  field,
  kind: 'changed',
  before,
  after,
});

const update = { ...base, changes: [changed('fullName', 'Maria Silva', 'Maria Souza')] };
const created = {
  ...base,
  action: 'training.create',
  entity: 'training',
  changes: [changed('title', null, 'Tiros de 100 m'), changed('blockCount', null, 2)],
};
const deleted = {
  ...base,
  action: 'training.delete',
  entity: 'training',
  changes: [changed('title', 'Tiros de 100 m', null)],
};
/** The API never sends values for a redacted field; the UI must not show them even if it did. */
const redacted = {
  ...base,
  action: 'athlete.health_update',
  entity: 'athlete',
  changes: [{ field: 'allergies', kind: 'redacted', before: 'Amendoim', after: 'Lactose' }],
};
const login = { ...base, action: 'user.password_change', entity: 'user', ip: null };

async function openEntry(entry: typeof base) {
  mockSession(adminUser);
  server.use(
    http.get('*/api/users', () => HttpResponse.json({ users: [], total: 0 })),
    http.get('*/api/audit-logs', () => HttpResponse.json({ entries: [entry], nextCursor: null })),
  );
  renderRoutes('/auditoria');
  const trigger = await screen.findByRole('button', { name: /^Ver detalhes de / });
  await userEvent.click(trigger);
  return { trigger, dialog: screen.getByRole('dialog', { name: 'Detalhes do registro' }) };
}

const headers = (dialog: HTMLElement) =>
  within(dialog)
    .getAllByRole('columnheader')
    .map((header) => header.textContent);

describe('Auditoria: the list', () => {
  it('has the columns Data e hora, Quem, Ação, Registro and IP, and no change cards', async () => {
    mockSession(adminUser);
    server.use(
      http.get('*/api/users', () => HttpResponse.json({ users: [], total: 0 })),
      http.get('*/api/audit-logs', () =>
        HttpResponse.json({ entries: [update], nextCursor: null }),
      ),
    );
    renderRoutes('/auditoria');
    const table = await screen.findByRole('table', { name: 'Registros de auditoria' });
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((header) => header.textContent),
    ).toEqual(['Data e hora', 'Quem', 'Ação', 'Registro', 'IP']);
    const row = within(table).getByRole('row', { name: /Pessoa atualizada/ });
    expect(within(row).getByText('203.0.113.9')).toHaveClass('hidden', 'as-table:lg:block');
    expect(within(row).queryByText('Maria Silva')).not.toBeInTheDocument();
    expect(within(row).queryByText('Antes')).not.toBeInTheDocument();
  });
});

describe('Auditoria: the detail dialog', () => {
  it('opens from a row button named after the action and date', async () => {
    const { trigger, dialog } = await openEntry(update);
    expect(trigger).toHaveAccessibleName('Ver detalhes de Pessoa atualizada em 10/05/2026 09:00');
    expect(within(dialog).getByText('Pessoa atualizada')).toBeVisible();
    expect(within(dialog).getByText('10/05/2026 09:00')).toBeVisible();
    expect(within(dialog).getByText('Ana Administradora')).toBeVisible();
    expect(within(dialog).getByText('Pessoa')).toBeVisible();
    expect(within(dialog).getByText(/Registro nº 41/)).toBeVisible();
    expect(within(dialog).getByText(/203\.0\.113\.9/)).toBeVisible();
  });

  it.each(['{Enter}', ' '])(
    'opens with the keyboard (%j) and returns focus on Esc',
    async (key) => {
      mockSession(adminUser);
      server.use(
        http.get('*/api/users', () => HttpResponse.json({ users: [], total: 0 })),
        http.get('*/api/audit-logs', () =>
          HttpResponse.json({ entries: [update], nextCursor: null }),
        ),
      );
      renderRoutes('/auditoria');
      const trigger = await screen.findByRole('button', { name: /^Ver detalhes de / });
      trigger.focus();
      await userEvent.keyboard(key);
      expect(screen.getByRole('dialog')).toBeVisible();
      await userEvent.keyboard('{Escape}');
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(trigger).toHaveFocus();
    },
  );

  it('closes with the X button and returns focus to the row', async () => {
    const { trigger, dialog } = await openEntry(update);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Fechar' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });

  it('closes on a click outside, but not on a click inside', async () => {
    const { trigger, dialog } = await openEntry(update);
    await userEvent.click(within(dialog).getByText('Pessoa atualizada'));
    expect(screen.getByRole('dialog')).toBeVisible();
    await userEvent.click(dialog.parentElement!);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });

  it('shows Antes and Depois for an update', async () => {
    const { dialog } = await openEntry(update);
    expect(headers(dialog)).toEqual(['Campo', 'Antes', 'Depois']);
    const row = within(dialog).getByRole('row', { name: /Nome/ });
    expect(within(row).getByRole('rowheader')).toHaveTextContent('Nome');
    const cells = within(row).getAllByRole('cell');
    expect(cells.map((cell) => cell.textContent)).toEqual(['Maria Silva', 'Maria Souza']);
  });

  it('shows only Depois for a created entry', async () => {
    const { dialog } = await openEntry(created);
    expect(headers(dialog)).toEqual(['Campo', 'Depois']);
    expect(within(dialog).getByText('Tiros de 100 m')).toBeVisible();
    expect(within(dialog).queryByText('vazio')).not.toBeInTheDocument();
  });

  it('shows only Antes for a deleted entry', async () => {
    const { dialog } = await openEntry(deleted);
    expect(headers(dialog)).toEqual(['Campo', 'Antes']);
    expect(within(dialog).getByText('Tiros de 100 m')).toBeVisible();
  });

  it('keeps both columns when an update only fills empty fields or clears them', async () => {
    const { dialog } = await openEntry({
      ...base,
      changes: [changed('phone', null, '64999990000')],
    });
    expect(headers(dialog)).toEqual(['Campo', 'Antes', 'Depois']);
    expect(within(dialog).getByText('vazio')).toBeVisible();
  });

  it('keeps both columns when a "create" action unexpectedly has an earlier value', async () => {
    const { dialog } = await openEntry({
      ...created,
      changes: [changed('title', 'Antigo', 'Novo')],
    });
    expect(headers(dialog)).toEqual(['Campo', 'Antes', 'Depois']);
  });

  it('shows "Dado protegido" for a redacted field and never a value', async () => {
    const { dialog } = await openEntry(redacted);
    const row = within(dialog).getByRole('row', { name: /Alergias/ });
    expect(within(row).getByText('Dado protegido')).toBeVisible();
    expect(dialog).not.toHaveTextContent('Amendoim');
    expect(dialog).not.toHaveTextContent('Lactose');
  });

  it('says an entry without field changes has none, keeping the other details', async () => {
    const { dialog } = await openEntry(login);
    expect(within(dialog).getByText('Este registro não tem alterações de campos.')).toBeVisible();
    expect(within(dialog).queryByRole('table')).not.toBeInTheDocument();
    expect(within(dialog).getByText('Senha alterada')).toBeVisible();
    expect(within(dialog).getByText(/Registro nº 41/)).toBeVisible();
    expect(within(dialog).getByText(/IP: não registrado/)).toBeVisible();
  });

  it('writes arrays and objects as readable text, never JSON', async () => {
    const { dialog } = await openEntry({
      ...base,
      changes: [
        changed('groupIds', [], ['g-1', 'g-2']),
        changed('attempts', null, [{ mark: '12,48', wind: 1.2 }]),
      ],
    });
    expect(within(dialog).getByText('g-1, g-2')).toBeVisible();
    expect(within(dialog).getByText('Marca: 12,48; Vento: 1.2')).toBeVisible();
    expect(dialog.textContent).not.toMatch(/[{}[\]"]/);
  });

  it('falls back to the raw name of an unknown field', async () => {
    const { dialog } = await openEntry({ ...base, changes: [changed('coachRole', 'a', 'b')] });
    expect(within(dialog).getByRole('rowheader', { name: 'coachRole' })).toBeVisible();
  });

  it('lets long values wrap and keeps their line breaks', async () => {
    const long = `Primeira linha.\nhttps://exemplo.example/${'a'.repeat(120)}`;
    const { dialog } = await openEntry({ ...base, changes: [changed('body', 'Curto.', long)] });
    const value = within(dialog).getByText(/Primeira linha\./);
    expect(value.textContent).toBe(long);
    expect(value).toHaveClass('whitespace-pre-wrap', '[overflow-wrap:anywhere]');
  });

  it('stretches the row button over the whole row, so a click anywhere opens it', async () => {
    const { trigger } = await openEntry(update);
    expect(trigger).toHaveClass('after:absolute', 'after:inset-0');
  });
});
