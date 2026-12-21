import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { errorBody, mockSession } from '@/test/api-mocks';
import { server } from '@/test/msw-server';
import { useNativeMultipart } from '@/test/native-multipart';
import { inToasts, renderRoutes } from '@/test/render-routes';
import { imageFile, makePartner, managementUser, mockSiteApi } from './test-helpers';

useNativeMultipart();

const partners = [
  makePartner(1, { kind: 'realization', name: 'Fundação JP', position: 0 }),
  makePartner(2, {
    kind: 'sponsor',
    name: 'Mercado Central',
    position: 0,
    linkUrl: 'https://mc.example.org',
  }),
  makePartner(3, { kind: 'sponsor', name: 'Padaria Sol', position: 1 }),
  makePartner(4, { kind: 'sponsor', name: 'Loja Antiga', position: 2, active: false }),
];

function group(name: string) {
  return screen.getByRole('region', { name });
}

describe('/site, aba Parceiros', () => {
  it('lists the six kinds as groups, with the partners of each', async () => {
    mockSession(managementUser);
    mockSiteApi({ partners });
    renderRoutes('/site?aba=parceiros');
    await screen.findByText('Fundação JP');
    // The toast region is a landmark of the app, not one of the tab's groups.
    const names = screen
      .getAllByRole('region')
      .map((region) => region.getAttribute('aria-label'))
      .filter((name) => !name?.startsWith('Notificações'));
    expect(names).toEqual([
      'Realização',
      'Patrocinadores',
      'Parceiros',
      'Supervisão',
      'Cronometragem',
      'Seguro',
    ]);
    expect(within(group('Patrocinadores')).getByText('Mercado Central')).toBeVisible();
    expect(
      within(group('Patrocinadores')).getByRole('img', { name: 'Mercado Central' }),
    ).toBeVisible();
    expect(within(group('Patrocinadores')).getByText('Inativo')).toBeVisible();
    expect(within(group('Seguro')).getByText('Nenhum parceiro neste grupo.')).toBeVisible();
  });

  it('shows a loading note, an error with retry, and an empty state', async () => {
    mockSession(managementUser);
    mockSiteApi();
    server.use(
      http.get(
        '*/api/site/partners',
        () => HttpResponse.json(errorBody('internal', 'x'), { status: 500 }),
        { once: true },
      ),
    );
    const user = userEvent.setup();
    renderRoutes('/site?aba=parceiros');
    expect(await screen.findByText('Carregando…')).toBeVisible();
    expect(await screen.findByText('Não foi possível carregar os parceiros.')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Tentar novamente' }));
    expect(await screen.findByText('Nenhum parceiro cadastrado.')).toBeVisible();
  });

  it('adds a partner to a kind with a logo and shows "Salvo."', async () => {
    mockSession(managementUser);
    const api = mockSiteApi({ partners });
    const user = userEvent.setup();
    renderRoutes('/site?aba=parceiros');
    await screen.findByText('Fundação JP');
    await user.click(
      within(group('Cronometragem')).getByRole('button', { name: 'Adicionar em Cronometragem' }),
    );
    const dialog = await screen.findByRole('dialog', { name: 'Novo parceiro' });
    expect(within(dialog).getByLabelText('Grupo')).toHaveValue('timing');
    await user.type(within(dialog).getByLabelText('Nome'), 'Cronos Tempo');
    await user.type(within(dialog).getByLabelText('Link (opcional)'), 'https://cronos.example.org');
    await user.upload(within(dialog).getByLabelText('Escolher logo'), imageFile('logo.png'));
    const preview = await within(dialog).findByRole('img', { name: 'Cronos Tempo' });
    expect(preview).toBeVisible();
    expect(within(dialog).getByText('Texto alternativo da logo: Cronos Tempo')).toBeVisible();
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));

    expect(await within(group('Cronometragem')).findByText('Cronos Tempo')).toBeVisible();
    expect(await inToasts().findByText('Salvo.')).toBeVisible();
    expect(api.bodies['POST /site/images']).toEqual([{ purpose: 'logo' }]);
    expect(api.bodies['POST /site/partners']?.[0]).toMatchObject({
      kind: 'timing',
      name: 'Cronos Tempo',
      linkUrl: 'https://cronos.example.org',
    });
  });

  it('asks for the name before sending', async () => {
    mockSession(managementUser);
    const api = mockSiteApi({ partners });
    const user = userEvent.setup();
    renderRoutes('/site?aba=parceiros');
    await screen.findByText('Fundação JP');
    await user.click(within(group('Seguro')).getByRole('button', { name: 'Adicionar em Seguro' }));
    const dialog = await screen.findByRole('dialog', { name: 'Novo parceiro' });
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));
    expect(await within(dialog).findByText('Informe o nome do parceiro.')).toBeVisible();
    expect(api.calls).not.toContain('POST /site/partners');
  });

  it('shows an invalid image error from the server next to the logo field', async () => {
    mockSession(managementUser);
    mockSiteApi({ partners });
    server.use(
      http.post('*/api/site/images', () =>
        HttpResponse.json(errorBody('invalid_image', 'Invalid image'), { status: 400 }),
      ),
    );
    const user = userEvent.setup();
    renderRoutes('/site?aba=parceiros');
    await screen.findByText('Fundação JP');
    await user.click(within(group('Seguro')).getByRole('button', { name: 'Adicionar em Seguro' }));
    const dialog = await screen.findByRole('dialog', { name: 'Novo parceiro' });
    await user.upload(within(dialog).getByLabelText('Escolher logo'), imageFile('logo.png'));
    expect(await within(dialog).findByText('Envie uma imagem em JPEG, PNG ou WebP.')).toBeVisible();
  });

  it('edits a partner and shows "Salvo."', async () => {
    mockSession(managementUser);
    const api = mockSiteApi({ partners });
    const user = userEvent.setup();
    renderRoutes('/site?aba=parceiros');
    await screen.findByText('Padaria Sol');
    await user.click(screen.getByRole('button', { name: 'Editar Padaria Sol' }));
    const dialog = await screen.findByRole('dialog', { name: 'Editar parceiro' });
    const name = within(dialog).getByLabelText('Nome');
    await user.clear(name);
    await user.type(name, 'Padaria Sol e Lua');
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));
    expect(await screen.findByText('Padaria Sol e Lua')).toBeVisible();
    expect(await inToasts().findByText('Salvo.')).toBeVisible();
    expect(api.bodies['PATCH /site/partners/:id']).toEqual([{ name: 'Padaria Sol e Lua' }]);
  });

  it('deactivates and reactivates a partner', async () => {
    mockSession(managementUser);
    const api = mockSiteApi({ partners });
    const user = userEvent.setup();
    renderRoutes('/site?aba=parceiros');
    await screen.findByText('Padaria Sol');
    await user.click(screen.getByRole('button', { name: 'Desativar Padaria Sol' }));
    expect(await screen.findByRole('button', { name: 'Ativar Padaria Sol' })).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Ativar Loja Antiga' }));
    expect(await screen.findByRole('button', { name: 'Desativar Loja Antiga' })).toBeVisible();
    expect(api.bodies['PATCH /site/partners/:id']).toEqual([{ active: false }, { active: true }]);
  });

  it('deletes a partner after confirming it by name', async () => {
    mockSession(managementUser);
    const api = mockSiteApi({ partners });
    const user = userEvent.setup();
    renderRoutes('/site?aba=parceiros');
    await screen.findByText('Padaria Sol');
    await user.click(screen.getByRole('button', { name: 'Excluir Padaria Sol' }));
    const confirm = await screen.findByRole('alertdialog', { name: 'Excluir parceiro' });
    expect(within(confirm).getByText(/Padaria Sol/)).toBeVisible();
    await user.click(within(confirm).getByRole('button', { name: 'Excluir' }));
    await waitFor(() => expect(screen.queryByText('Padaria Sol')).not.toBeInTheDocument());
    expect(api.calls).toContain('DELETE /site/partners/:id');
  });

  it('moves a partner down inside its kind and refreshes the order', async () => {
    mockSession(managementUser);
    const api = mockSiteApi({ partners });
    const user = userEvent.setup();
    renderRoutes('/site?aba=parceiros');
    await screen.findByText('Mercado Central');
    expect(screen.getByRole('button', { name: 'Mover Mercado Central para cima' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Mover Loja Antiga para baixo' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Mover Mercado Central para baixo' }));
    await waitFor(() => {
      const order = within(group('Patrocinadores'))
        .getAllByRole('listitem')
        .map((item) => item.getAttribute('aria-label'));
      expect(order).toEqual(['Padaria Sol', 'Mercado Central', 'Loja Antiga']);
    });
    expect(api.bodies['POST /site/partners/:id/move']).toEqual([{ direction: 'down' }]);
  });

  it('shows "Exemplo" on a sample partner until management edits it', async () => {
    mockSession(managementUser);
    mockSiteApi({
      partners: [makePartner(1, { kind: 'partner', name: 'Exemplo SA', isSample: true })],
    });
    const user = userEvent.setup();
    renderRoutes('/site?aba=parceiros');
    const item = await screen.findByRole('listitem', { name: 'Exemplo SA' });
    expect(within(item).getByText('Exemplo')).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Editar Exemplo SA' }));
    const dialog = await screen.findByRole('dialog', { name: 'Editar parceiro' });
    await user.type(within(dialog).getByLabelText('Link (opcional)'), 'https://real.example.org');
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await waitFor(() =>
      expect(
        within(screen.getByRole('listitem', { name: 'Exemplo SA' })).queryByText('Exemplo'),
      ).not.toBeInTheDocument(),
    );
  });
});
