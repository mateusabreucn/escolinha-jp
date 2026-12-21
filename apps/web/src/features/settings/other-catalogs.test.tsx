import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { adminUser, coachUser, mockSession } from '@/test/api-mocks';
import { renderRoutes } from '@/test/render-routes';
import { ID, documentType, location, mockCatalog, mockWrite } from './test-helpers';
import { pick } from '@/test/select';

describe('/configuracoes/tipos-de-documento', () => {
  const identity = documentType(
    ID.a,
    'Documento de identidade do atleta',
    'enrollment',
    false,
    null,
  );
  const medical = documentType(ID.b, 'Atestado médico', 'competition', false, 12);

  it('lists document types with requirement and validity labels in pt-BR', async () => {
    mockSession(adminUser);
    mockCatalog('document-types', () => [identity, medical]);
    renderRoutes('/configuracoes/tipos-de-documento');
    expect(await screen.findByRole('heading', { name: 'Tipos de documento' })).toBeVisible();
    const row = await screen.findByRole('listitem', { name: 'Atestado médico' });
    expect(within(row).getByText('Competição')).toBeVisible();
    expect(within(row).getByText('Vale 12 meses')).toBeVisible();
    const other = screen.getByRole('listitem', { name: 'Documento de identidade do atleta' });
    expect(within(other).getByText('Inscrição')).toBeVisible();
  });

  it('creates a document type for minors only with a validity', async () => {
    mockSession(adminUser);
    mockCatalog('document-types', () => [identity]);
    const calls = mockWrite('post', 'document-types', {
      status: 201,
      body: documentType(ID.c, 'Autorização de viagem', 'competition', true, 6),
    });
    renderRoutes('/configuracoes/tipos-de-documento');
    await screen.findByRole('listitem', { name: identity.name });
    await userEvent.click(screen.getByRole('button', { name: 'Novo tipo de documento' }));
    const dialog = await screen.findByRole('dialog', { name: 'Novo tipo de documento' });
    await userEvent.type(within(dialog).getByLabelText('Nome'), 'Autorização de viagem');
    await pick(userEvent, within(dialog).getByLabelText('Quando é exigido'), 'Competição');
    await userEvent.click(
      within(dialog).getByRole('checkbox', { name: 'Só para menores de 18 anos' }),
    );
    await userEvent.type(within(dialog).getByLabelText('Validade em meses'), '6');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]?.body).toEqual({
      name: 'Autorização de viagem',
      requirement: 'competition',
      minorsOnly: true,
      validityMonths: 6,
    });
  });

  it('edits a document type and clears its validity', async () => {
    mockSession(adminUser);
    mockCatalog('document-types', () => [medical]);
    const calls = mockWrite('patch', `document-types/${ID.b}`, { status: 200, body: medical });
    renderRoutes('/configuracoes/tipos-de-documento');
    await userEvent.click(await screen.findByRole('button', { name: 'Editar Atestado médico' }));
    const dialog = await screen.findByRole('dialog', { name: 'Editar tipo de documento' });
    expect(within(dialog).getByLabelText('Validade em meses')).toHaveValue(12);
    await userEvent.clear(within(dialog).getByLabelText('Validade em meses'));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]?.body).toEqual({ validityMonths: null });
  });

  it('deactivates after confirmation', async () => {
    mockSession(adminUser);
    mockCatalog('document-types', () => [medical]);
    const calls = mockWrite('post', `document-types/${ID.b}/deactivate`, {
      status: 200,
      body: { ...medical, active: false },
    });
    renderRoutes('/configuracoes/tipos-de-documento');
    await userEvent.click(await screen.findByRole('button', { name: 'Desativar Atestado médico' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Desativar Atestado médico?' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Desativar' }));
    await waitFor(() => expect(calls).toHaveLength(1));
  });
});

describe('/configuracoes/locais', () => {
  const track = location(ID.a, 'Pista da Prefeitura', 'Rua das Flores, 100');
  const gym = location(ID.b, 'Ginásio', null);

  it('lists locations with their address, or a dash when there is none', async () => {
    mockSession(adminUser);
    mockCatalog('locations', () => [track, gym]);
    renderRoutes('/configuracoes/locais');
    expect(await screen.findByRole('heading', { name: 'Locais' })).toBeVisible();
    expect(
      within(await screen.findByRole('listitem', { name: 'Pista da Prefeitura' })).getByText(
        'Rua das Flores, 100',
      ),
    ).toBeVisible();
    expect(
      within(screen.getByRole('listitem', { name: 'Ginásio' })).getByText('Sem endereço'),
    ).toBeVisible();
  });

  it('shows the empty state', async () => {
    mockSession(adminUser);
    mockCatalog('locations', () => []);
    renderRoutes('/configuracoes/locais');
    expect(await screen.findByText('Nenhum local cadastrado.')).toBeVisible();
  });

  it('creates a location', async () => {
    mockSession(adminUser);
    let rows = [track];
    mockCatalog('locations', () => rows);
    const calls = mockWrite('post', 'locations', (call) => {
      const created = location(ID.c, (call.body as { name: string }).name, null);
      rows = [...rows, created];
      return { status: 201, body: created };
    });
    renderRoutes('/configuracoes/locais');
    await screen.findByRole('listitem', { name: 'Pista da Prefeitura' });
    await userEvent.click(screen.getByRole('button', { name: 'Novo local' }));
    const dialog = await screen.findByRole('dialog', { name: 'Novo local' });
    await userEvent.type(within(dialog).getByLabelText('Nome'), 'Quadra coberta');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Salvar' }));
    expect(await screen.findByRole('listitem', { name: 'Quadra coberta' })).toBeVisible();
    expect(calls[0]?.body).toEqual({ name: 'Quadra coberta' });
  });

  it('edits the address', async () => {
    mockSession(adminUser);
    mockCatalog('locations', () => [gym]);
    const calls = mockWrite('patch', `locations/${ID.b}`, { status: 200, body: gym });
    renderRoutes('/configuracoes/locais');
    await userEvent.click(await screen.findByRole('button', { name: 'Editar Ginásio' }));
    const dialog = await screen.findByRole('dialog', { name: 'Editar local' });
    await userEvent.type(within(dialog).getByLabelText('Endereço'), 'Av. Central, 5');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]?.body).toEqual({ address: 'Av. Central, 5' });
  });

  it('shows the no-permission state to a coach', async () => {
    mockSession(coachUser);
    renderRoutes('/configuracoes/locais');
    expect(await screen.findByText('Você não tem permissão para ver esta página.')).toBeVisible();
  });
});

describe('/configuracoes/categorias-de-estoque', () => {
  const uniforms = { id: ID.a, name: 'Uniformes', sortOrder: 1, active: true };
  const training = { id: ID.b, name: 'Material de treino', sortOrder: 2, active: true };
  const inactive = { id: ID.c, name: 'Antigos', sortOrder: 3, active: false };

  it('lists seeded stock categories', async () => {
    mockSession(adminUser);
    mockCatalog('inventory-categories', () => [uniforms, training]);
    renderRoutes('/configuracoes/categorias-de-estoque');
    expect(await screen.findByRole('heading', { name: 'Categorias de estoque' })).toBeVisible();
    expect(await screen.findByRole('listitem', { name: 'Uniformes' })).toBeVisible();
    expect(screen.getByRole('listitem', { name: 'Material de treino' })).toBeVisible();
  });

  it('creates a stock category', async () => {
    mockSession(adminUser);
    let rows = [uniforms];
    mockCatalog('inventory-categories', () => rows);
    const calls = mockWrite('post', 'inventory-categories', (call) => {
      const created = {
        id: ID.d,
        name: (call.body as { name: string }).name,
        sortOrder: 2,
        active: true,
      };
      rows = [...rows, created];
      return { status: 201, body: created };
    });
    renderRoutes('/configuracoes/categorias-de-estoque');
    await screen.findByRole('listitem', { name: 'Uniformes' });
    await userEvent.click(screen.getByRole('button', { name: 'Nova categoria de estoque' }));
    const dialog = await screen.findByRole('dialog', { name: 'Nova categoria de estoque' });
    await userEvent.type(within(dialog).getByLabelText('Nome'), 'Equipamentos');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Salvar' }));
    expect(await screen.findByRole('listitem', { name: 'Equipamentos' })).toBeVisible();
    expect(calls[0]?.body).toEqual({ name: 'Equipamentos' });
  });

  it('renames a stock category', async () => {
    mockSession(adminUser);
    mockCatalog('inventory-categories', () => [uniforms]);
    const calls = mockWrite('patch', `inventory-categories/${ID.a}`, {
      status: 200,
      body: { ...uniforms, name: 'Uniformes de prova' },
    });
    renderRoutes('/configuracoes/categorias-de-estoque');
    await userEvent.click(await screen.findByRole('button', { name: 'Editar Uniformes' }));
    const dialog = await screen.findByRole('dialog', { name: 'Editar categoria de estoque' });
    const nameInput = within(dialog).getByLabelText('Nome');
    await userEvent.clear(nameInput);
    await userEvent.type(nameInput, 'Uniformes de prova');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]?.body).toEqual({ name: 'Uniformes de prova' });
  });

  it('deactivates and reactivates a stock category', async () => {
    mockSession(adminUser);
    mockCatalog('inventory-categories', () => [uniforms, inactive]);
    const deactivateCalls = mockWrite('post', `inventory-categories/${ID.a}/deactivate`, {
      status: 200,
      body: { ...uniforms, active: false },
    });
    const reactivateCalls = mockWrite('post', `inventory-categories/${ID.c}/reactivate`, {
      status: 200,
      body: { ...inactive, active: true },
    });
    renderRoutes('/configuracoes/categorias-de-estoque');
    await userEvent.click(await screen.findByRole('button', { name: 'Desativar Uniformes' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Desativar Uniformes?' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Desativar' }));
    await waitFor(() => expect(deactivateCalls).toHaveLength(1));

    await userEvent.click(screen.getByRole('checkbox', { name: 'Mostrar inativos' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Reativar Antigos' }));
    const reactivateDialog = await screen.findByRole('alertdialog', { name: 'Reativar Antigos?' });
    await userEvent.click(within(reactivateDialog).getByRole('button', { name: 'Reativar' }));
    await waitFor(() => expect(reactivateCalls).toHaveLength(1));
  });

  it('shows the no-permission state to a coach', async () => {
    mockSession(coachUser);
    renderRoutes('/configuracoes/categorias-de-estoque');
    expect(await screen.findByText('Você não tem permissão para ver esta página.')).toBeVisible();
  });
});
