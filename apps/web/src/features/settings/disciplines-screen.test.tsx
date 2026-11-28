import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { adminUser, mockSession } from '@/test/api-mocks';
import { renderRoutes } from '@/test/render-routes';
import { ID, discipline, mockCatalog, mockWrite, modality } from './test-helpers';

const running = modality(ID.a, 'Corrida', null);
const sprint = modality(ID.b, 'Velocidade', ID.a);
const jumps = modality(ID.c, 'Saltos', null);
const hundred = discipline(ID.d, ID.b, '100 m rasos', 'time', 'lower');
const longJump = discipline(ID.e, ID.c, 'Salto em distância', 'distance', 'higher');

function mockLists() {
  mockCatalog('modalities', () => [running, sprint, jumps]);
  mockCatalog('disciplines', () => [hundred, longJump]);
}

describe('/configuracoes/provas', () => {
  it('groups disciplines by modality with measurement and direction in pt-BR', async () => {
    mockSession(adminUser);
    mockLists();
    renderRoutes('/configuracoes/provas');
    expect(await screen.findByRole('heading', { name: 'Provas' })).toBeVisible();
    const group = await screen.findByRole('group', { name: 'Corrida › Velocidade' });
    const row = within(group).getByRole('listitem', { name: '100 m rasos' });
    expect(within(row).getByText('Tempo')).toBeVisible();
    expect(within(row).getByText('Menor é melhor')).toBeVisible();
    const other = screen.getByRole('group', { name: 'Saltos' });
    const jump = within(other).getByRole('listitem', { name: 'Salto em distância' });
    expect(within(jump).getByText('Distância')).toBeVisible();
    expect(within(jump).getByText('Maior é melhor')).toBeVisible();
  });

  it('shows the empty state', async () => {
    mockSession(adminUser);
    mockCatalog('modalities', () => [running]);
    mockCatalog('disciplines', () => []);
    renderRoutes('/configuracoes/provas');
    expect(await screen.findByText('Nenhuma prova cadastrada.')).toBeVisible();
  });

  it('creates a discipline in a chosen modality', async () => {
    mockSession(adminUser);
    let rows = [hundred];
    mockCatalog('modalities', () => [running, sprint, jumps]);
    mockCatalog('disciplines', () => rows);
    const calls = mockWrite('post', 'disciplines', (call) => {
      const body = call.body as { name: string; modalityId: string };
      const created = discipline(ID.e, body.modalityId, body.name, 'distance', 'higher');
      rows = [...rows, created];
      return { status: 201, body: created };
    });
    renderRoutes('/configuracoes/provas');
    await screen.findByRole('group', { name: 'Corrida › Velocidade' });
    await userEvent.click(screen.getByRole('button', { name: 'Nova prova' }));
    const dialog = await screen.findByRole('dialog', { name: 'Nova prova' });
    await userEvent.type(within(dialog).getByLabelText('Nome'), 'Salto triplo');
    await userEvent.selectOptions(within(dialog).getByLabelText('Modalidade'), 'Saltos');
    await userEvent.selectOptions(within(dialog).getByLabelText('Medida'), 'Distância');
    await userEvent.selectOptions(
      within(dialog).getByLabelText('Melhor resultado'),
      'Maior é melhor',
    );
    await userEvent.click(within(dialog).getByRole('button', { name: 'Salvar' }));
    expect(await screen.findByRole('listitem', { name: 'Salto triplo' })).toBeVisible();
    expect(calls[0]?.body).toEqual({
      name: 'Salto triplo',
      modalityId: ID.c,
      measurement: 'distance',
      better: 'higher',
    });
  });

  it('asks for a modality before sending', async () => {
    mockSession(adminUser);
    mockLists();
    renderRoutes('/configuracoes/provas');
    await screen.findByRole('group', { name: 'Saltos' });
    await userEvent.click(screen.getByRole('button', { name: 'Nova prova' }));
    const dialog = await screen.findByRole('dialog', { name: 'Nova prova' });
    await userEvent.type(within(dialog).getByLabelText('Nome'), 'Salto triplo');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Salvar' }));
    expect(await within(dialog).findByText('Escolha a modalidade.')).toBeVisible();
  });

  it('edits a discipline sending only what changed', async () => {
    mockSession(adminUser);
    mockLists();
    const calls = mockWrite('patch', `disciplines/${ID.d}`, {
      status: 200,
      body: { ...hundred, better: 'higher' },
    });
    renderRoutes('/configuracoes/provas');
    await userEvent.click(await screen.findByRole('button', { name: 'Editar 100 m rasos' }));
    const dialog = await screen.findByRole('dialog', { name: 'Editar prova' });
    await userEvent.selectOptions(
      within(dialog).getByLabelText('Melhor resultado'),
      'Maior é melhor',
    );
    await userEvent.click(within(dialog).getByRole('button', { name: 'Salvar' }));
    await screen.findByRole('group', { name: 'Saltos' });
    expect(calls[0]?.body).toEqual({ better: 'higher' });
  });

  it('shows the API message for invalid_modality', async () => {
    mockSession(adminUser);
    mockLists();
    mockWrite('patch', `disciplines/${ID.d}`, {
      status: 400,
      code: 'invalid_modality',
      message: 'Escolha uma modalidade que exista.',
    });
    renderRoutes('/configuracoes/provas');
    await userEvent.click(await screen.findByRole('button', { name: 'Editar 100 m rasos' }));
    const dialog = await screen.findByRole('dialog', { name: 'Editar prova' });
    await userEvent.selectOptions(within(dialog).getByLabelText('Medida'), 'Pontos');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Salvar' }));
    expect(await within(dialog).findByText('Escolha uma modalidade que exista.')).toBeVisible();
  });
});
