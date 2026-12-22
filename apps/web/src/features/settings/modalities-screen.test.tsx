import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { adminUser, mockSession } from '@/test/api-mocks';
import { renderRoutes } from '@/test/render-routes';
import { ID, mockCatalog, mockWrite, modality } from './test-helpers';
import { optionTexts, pick } from '@/test/select';

const running = modality(ID.a, 'Corrida', null);
const sprint = modality(ID.b, 'Velocidade', ID.a);
const field = modality(ID.c, 'Campo', null);
const hurdlesOld = modality(ID.d, 'Obstáculos', ID.a, false);

function item(name: string) {
  return screen.findByRole('row', { name });
}

describe('/configuracoes/modalidades', () => {
  it('shows modalities as a two-level tree: a child row sits one level below its parent', async () => {
    mockSession(adminUser);
    mockCatalog('modalities', () => [running, sprint, field, hurdlesOld]);
    renderRoutes('/configuracoes/modalidades');
    expect(await screen.findByRole('heading', { name: 'Modalidades' })).toBeVisible();
    await item('Velocidade');
    const rows = within(screen.getByRole('table', { name: 'Modalidades' })).getAllByRole('row');
    expect(rows.map((row) => row.getAttribute('aria-label'))).toEqual([
      null,
      'Campo',
      'Corrida',
      'Velocidade',
    ]);
    expect(await item('Corrida')).toHaveAttribute('aria-level', '1');
    expect(await item('Velocidade')).toHaveAttribute('aria-level', '2');
    expect(await item('Campo')).toHaveAttribute('aria-level', '1');
    expect(screen.queryByRole('row', { name: 'Obstáculos' })).not.toBeInTheDocument();
  });

  it('shows inactive children under "Mostrar inativos"', async () => {
    mockSession(adminUser);
    mockCatalog('modalities', () => [running, sprint, hurdlesOld]);
    renderRoutes('/configuracoes/modalidades');
    await item('Corrida');
    await userEvent.click(screen.getByRole('checkbox', { name: 'Mostrar inativos' }));
    const child = await item('Obstáculos');
    expect(child).toHaveAttribute('aria-level', '2');
    expect(within(child).getByText('Inativo')).toBeVisible();
  });

  it('shows the empty state', async () => {
    mockSession(adminUser);
    mockCatalog('modalities', () => []);
    renderRoutes('/configuracoes/modalidades');
    expect(await screen.findByText('Nenhuma modalidade cadastrada.')).toBeVisible();
  });

  it('creates a sub-modality under a chosen main modality', async () => {
    mockSession(adminUser);
    let rows = [running, field];
    mockCatalog('modalities', () => rows);
    const calls = mockWrite('post', 'modalities', (call) => {
      const body = call.body as { name: string; parentId: string };
      const created = modality(ID.e, body.name, body.parentId);
      rows = [...rows, created];
      return { status: 201, body: created };
    });
    renderRoutes('/configuracoes/modalidades');
    await item('Corrida');
    await userEvent.click(screen.getByRole('button', { name: 'Nova modalidade' }));
    const dialog = await screen.findByRole('dialog', { name: 'Nova modalidade' });
    await userEvent.type(within(dialog).getByLabelText('Nome'), 'Meio-fundo');
    const parent = within(dialog).getByLabelText('Modalidade principal');
    // Only active main modalities are offered, by name, and "none" means a main modality.
    expect(await optionTexts(userEvent, parent)).toEqual([
      'Nenhuma (é uma modalidade principal)',
      'Campo',
      'Corrida',
    ]);
    await pick(userEvent, parent, 'Corrida');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Salvar' }));
    expect(await item('Meio-fundo')).toHaveAttribute('aria-level', '2');
    expect(calls[0]?.body).toEqual({ name: 'Meio-fundo', parentId: ID.a });
  });

  it('creates a main modality when no parent is chosen', async () => {
    mockSession(adminUser);
    mockCatalog('modalities', () => [running]);
    const calls = mockWrite('post', 'modalities', {
      status: 201,
      body: modality(ID.e, 'Marcha', null),
    });
    renderRoutes('/configuracoes/modalidades');
    await item('Corrida');
    await userEvent.click(screen.getByRole('button', { name: 'Nova modalidade' }));
    const dialog = await screen.findByRole('dialog', { name: 'Nova modalidade' });
    await userEvent.type(within(dialog).getByLabelText('Nome'), 'Marcha');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Salvar' }));
    await screen.findByRole('row', { name: 'Corrida' });
    expect(calls[0]?.body).toEqual({ name: 'Marcha', parentId: null });
  });

  it('shows the API message for invalid_parent', async () => {
    mockSession(adminUser);
    mockCatalog('modalities', () => [running, sprint]);
    mockWrite('patch', `modalities/${ID.a}`, {
      status: 400,
      code: 'invalid_parent',
      message: 'Escolha uma modalidade principal. Uma modalidade só pode ter dois níveis.',
    });
    renderRoutes('/configuracoes/modalidades');
    await userEvent.click(await screen.findByRole('button', { name: 'Editar Corrida' }));
    const dialog = await screen.findByRole('dialog', { name: 'Editar modalidade' });
    await userEvent.type(within(dialog).getByLabelText('Nome'), ' longa');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Salvar' }));
    expect(
      await within(dialog).findByText(
        'Escolha uma modalidade principal. Uma modalidade só pode ter dois níveis.',
      ),
    ).toBeVisible();
  });

  it('deactivates a modality after confirmation', async () => {
    mockSession(adminUser);
    let rows = [field];
    mockCatalog('modalities', () => rows);
    const calls = mockWrite('post', `modalities/${ID.c}/deactivate`, () => {
      const changed = { ...field, active: false };
      rows = [changed];
      return { status: 200, body: changed };
    });
    renderRoutes('/configuracoes/modalidades');
    await userEvent.click(await screen.findByRole('button', { name: 'Desativar Campo' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Desativar Campo?' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Desativar' }));
    await screen.findByText('Nenhum resultado para os filtros aplicados.');
    expect(calls).toHaveLength(1);
  });
});
