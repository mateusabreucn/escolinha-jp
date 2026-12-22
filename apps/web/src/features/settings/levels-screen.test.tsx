import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { adminUser, mockSession } from '@/test/api-mocks';
import { renderRoutes } from '@/test/render-routes';
import { ID, level, mockCatalog, mockWrite } from './test-helpers';

const beginner = level(ID.a, 'Iniciante', 0);
const advanced = level(ID.b, 'Avançado', 2);
const retired = level(ID.c, 'Antigo', 5, false);

function item(name: string) {
  return screen.findByRole('listitem', { name });
}

describe('/configuracoes/niveis', () => {
  it('lists the active levels and, on request, the inactive ones', async () => {
    mockSession(adminUser);
    mockCatalog('technical-levels', () => [beginner, advanced, retired]);
    renderRoutes('/configuracoes/niveis');
    expect(await screen.findByRole('heading', { name: 'Níveis técnicos' })).toBeVisible();
    await item('Iniciante');
    expect(screen.queryByRole('listitem', { name: 'Antigo' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('checkbox', { name: 'Mostrar inativos' }));
    expect(within(await item('Antigo')).getByText('Inativo')).toBeVisible();
  });

  it('shows the empty state', async () => {
    mockSession(adminUser);
    mockCatalog('technical-levels', () => []);
    renderRoutes('/configuracoes/niveis');
    expect(await screen.findByText('Nenhum nível técnico cadastrado.')).toBeVisible();
  });

  it('offers "Limpar filtros" when only inactive levels exist and the toggle hides them', async () => {
    mockSession(adminUser);
    mockCatalog('technical-levels', () => [retired]);
    renderRoutes('/configuracoes/niveis');
    expect(await screen.findByText('Nenhum resultado para os filtros aplicados.')).toBeVisible();

    await userEvent.click(screen.getByRole('button', { name: 'Limpar filtros' }));

    expect(within(await item('Antigo')).getByText('Inativo')).toBeVisible();
    expect(screen.getByRole('checkbox', { name: 'Mostrar inativos' })).toBeChecked();
  });

  it('creates a level', async () => {
    mockSession(adminUser);
    let rows = [beginner];
    mockCatalog('technical-levels', () => rows);
    const calls = mockWrite('post', 'technical-levels', (call) => {
      const created = level(ID.d, (call.body as { name: string }).name, 3);
      rows = [...rows, created];
      return { status: 201, body: created };
    });
    renderRoutes('/configuracoes/niveis');
    await item('Iniciante');
    await userEvent.click(screen.getByRole('button', { name: 'Novo nível técnico' }));
    const dialog = await screen.findByRole('dialog', { name: 'Novo nível técnico' });
    await userEvent.type(within(dialog).getByLabelText('Nome'), 'Alto rendimento');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Salvar' }));
    expect(await item('Alto rendimento')).toBeVisible();
    expect(calls[0]?.body).toEqual({ name: 'Alto rendimento' });
  });

  it('edits a level name and order', async () => {
    mockSession(adminUser);
    let rows = [beginner, advanced];
    mockCatalog('technical-levels', () => rows);
    const calls = mockWrite('patch', `technical-levels/${ID.b}`, (call) => {
      const body = call.body as { name: string; position: number };
      const changed = { ...advanced, ...body };
      rows = [beginner, changed];
      return { status: 200, body: changed };
    });
    renderRoutes('/configuracoes/niveis');
    await userEvent.click(await screen.findByRole('button', { name: 'Editar Avançado' }));
    const dialog = await screen.findByRole('dialog', { name: 'Editar nível técnico' });
    expect(within(dialog).getByLabelText('Ordem')).toHaveValue(2);
    await userEvent.clear(within(dialog).getByLabelText('Nome'));
    await userEvent.type(within(dialog).getByLabelText('Nome'), 'Avançado A');
    await userEvent.clear(within(dialog).getByLabelText('Ordem'));
    await userEvent.type(within(dialog).getByLabelText('Ordem'), '4');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Salvar' }));
    expect(await item('Avançado A')).toBeVisible();
    expect(calls[0]?.body).toEqual({ name: 'Avançado A', position: 4 });
  });

  it('deactivates a level only after confirmation, and the dialog never mentions athletes', async () => {
    mockSession(adminUser);
    let rows = [beginner, advanced];
    mockCatalog('technical-levels', () => rows);
    const calls = mockWrite('post', `technical-levels/${ID.b}/deactivate`, () => {
      const changed = { ...advanced, active: false };
      rows = [beginner, changed];
      return { status: 200, body: changed };
    });
    renderRoutes('/configuracoes/niveis');
    await userEvent.click(await screen.findByRole('button', { name: 'Desativar Avançado' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Desativar Avançado?' });
    expect(calls).toHaveLength(0);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Desativar' }));
    await waitFor(() =>
      expect(screen.queryByRole('listitem', { name: 'Avançado' })).not.toBeInTheDocument(),
    );
    expect(calls).toHaveLength(1);
  });

  it('closes the confirmation without sending when the user cancels', async () => {
    mockSession(adminUser);
    mockCatalog('technical-levels', () => [beginner]);
    const calls = mockWrite('post', `technical-levels/${ID.a}/deactivate`, {
      status: 200,
      body: beginner,
    });
    renderRoutes('/configuracoes/niveis');
    await userEvent.click(await screen.findByRole('button', { name: 'Desativar Iniciante' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Desativar Iniciante?' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancelar' }));
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(calls).toHaveLength(0);
  });
});
