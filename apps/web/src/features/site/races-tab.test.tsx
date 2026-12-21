import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { errorBody, mockSession } from '@/test/api-mocks';
import { server } from '@/test/msw-server';
import { useNativeMultipart } from '@/test/native-multipart';
import { inToasts, renderRoutes } from '@/test/render-routes';
import { imageFile, makeRace, managementUser, mockSiteApi } from './test-helpers';
import { pick } from '@/test/select';

useNativeMultipart();

const races = [
  makeRace(1, { title: '1ª Etapa', raceDate: '2027-04-05', place: 'Parque Municipal' }),
  makeRace(2, { title: '2ª Etapa', raceDate: '2027-05-05', registrationUrl: null, status: 'soon' }),
  makeRace(3, { title: '3ª Etapa', raceDate: '2025-06-05', status: 'closed' }),
];

function card(title: string) {
  return screen.getByRole('article', { name: title });
}

describe('/site, aba Corridas', () => {
  it('lists the races of the active year with the status the site shows', async () => {
    mockSession(managementUser);
    mockSiteApi({ races });
    renderRoutes('/site');
    expect(await screen.findByRole('article', { name: '1ª Etapa' })).toBeVisible();
    expect(within(card('1ª Etapa')).getByText('05/04/2027')).toBeVisible();
    expect(within(card('1ª Etapa')).getByText('Rio Verde · Parque Municipal')).toBeVisible();
    expect(within(card('1ª Etapa')).getByText('Inscreva-se')).toBeVisible();
    expect(within(card('1ª Etapa')).getByRole('img', { name: 'Banner: 1ª Etapa' })).toHaveAttribute(
      'src',
      races[0]!.imageUrl!,
    );
    expect(within(card('2ª Etapa')).getByText('Inscrições em breve')).toBeVisible();
    expect(within(card('3ª Etapa')).getByText('Encerrada')).toBeVisible();
  });

  it('shows a loading note, then an empty state with the actions', async () => {
    mockSession(managementUser);
    mockSiteApi();
    renderRoutes('/site');
    expect(await screen.findByText('Carregando…')).toBeVisible();
    expect(await screen.findByText('Nenhuma corrida neste ano.')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Nova corrida' })).toBeVisible();
  });

  it('shows an error with "Tentar novamente" that loads the list again', async () => {
    mockSession(managementUser);
    mockSiteApi({ races });
    server.use(
      http.get(
        '*/api/site/races',
        () => HttpResponse.json(errorBody('internal', 'x'), { status: 500 }),
        { once: true },
      ),
    );
    const user = userEvent.setup();
    renderRoutes('/site');
    expect(await screen.findByText('Não foi possível carregar as corridas.')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Tentar novamente' }));
    expect(await screen.findByRole('article', { name: '1ª Etapa' })).toBeVisible();
  });

  it('creates a race with a banner and shows "Salvo." and the new card', async () => {
    mockSession(managementUser);
    const api = mockSiteApi({ races });
    const user = userEvent.setup();
    renderRoutes('/site');
    await user.click(await screen.findByRole('button', { name: 'Nova corrida' }));
    const dialog = await screen.findByRole('dialog', { name: 'Nova corrida' });
    await user.type(within(dialog).getByLabelText('Título'), '4ª Etapa');
    await user.type(within(dialog).getByLabelText('Data da corrida'), '05092027');
    await user.type(within(dialog).getByLabelText('Cidade'), 'Rio Verde');
    await user.type(
      within(dialog).getByLabelText('Link de inscrição (opcional)'),
      'https://x.example.org/4',
    );
    await user.type(within(dialog).getByLabelText('Observação (opcional)'), 'Lote 1 até 20/03');
    await user.upload(within(dialog).getByLabelText('Escolher banner'), imageFile());
    expect(
      await within(dialog).findByRole('img', { name: 'Pré-visualização do banner' }),
    ).toBeVisible();
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));

    expect(await screen.findByRole('article', { name: '4ª Etapa' })).toBeVisible();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(await inToasts().findByText('Salvo.')).toBeVisible();
    expect(api.bodies['POST /site/images']).toEqual([{ purpose: 'race' }]);
    expect(api.bodies['POST /site/races']?.[0]).toMatchObject({
      circuitYear: 2027,
      title: '4ª Etapa',
      raceDate: '2027-09-05',
      city: 'Rio Verde',
      registrationUrl: 'https://x.example.org/4',
      note: 'Lote 1 até 20/03',
    });
  });

  it('asks for the required fields in Portuguese before sending', async () => {
    mockSession(managementUser);
    const api = mockSiteApi({ races });
    const user = userEvent.setup();
    renderRoutes('/site');
    await user.click(await screen.findByRole('button', { name: 'Nova corrida' }));
    const dialog = await screen.findByRole('dialog', { name: 'Nova corrida' });
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));
    expect(await within(dialog).findByText('Informe o título da corrida.')).toBeVisible();
    expect(within(dialog).getByText('Informe a data da corrida.')).toBeVisible();
    expect(within(dialog).getByText('Informe a cidade.')).toBeVisible();
    expect(api.calls).not.toContain('POST /site/races');
  });

  it('shows an invalid link error from the server next to the field and keeps the dialog', async () => {
    mockSession(managementUser);
    mockSiteApi({ races });
    server.use(
      http.patch('*/api/site/races/:id', () =>
        HttpResponse.json(errorBody('invalid_url', 'Invalid url'), { status: 400 }),
      ),
    );
    const user = userEvent.setup();
    renderRoutes('/site');
    await screen.findByRole('article', { name: '1ª Etapa' });
    await user.click(within(card('1ª Etapa')).getByRole('button', { name: 'Editar 1ª Etapa' }));
    const dialog = await screen.findByRole('dialog', { name: 'Editar corrida' });
    const link = within(dialog).getByLabelText('Link de inscrição (opcional)');
    await user.clear(link);
    await user.type(link, 'http://inseguro.example.org');
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));
    const message = await within(dialog).findByText(
      'Informe um link que comece com https:// e tenha até 500 caracteres.',
    );
    expect(link).toHaveAccessibleDescription(message.textContent ?? '');
    expect(screen.queryByText('Invalid url')).not.toBeInTheDocument();
  });

  it('shows a banner error from the server next to the banner field', async () => {
    mockSession(managementUser);
    mockSiteApi({ races });
    server.use(
      http.post('*/api/site/images', () =>
        HttpResponse.json(errorBody('file_too_large', 'File too large'), { status: 413 }),
      ),
    );
    const user = userEvent.setup();
    renderRoutes('/site');
    await user.click(await screen.findByRole('button', { name: 'Nova corrida' }));
    const dialog = await screen.findByRole('dialog', { name: 'Nova corrida' });
    await user.upload(within(dialog).getByLabelText('Escolher banner'), imageFile());
    expect(
      await within(dialog).findByText('A imagem passa de 5 MB. Escolha um arquivo menor.'),
    ).toBeVisible();
  });

  it('edits a race, sends only the changed fields and shows "Salvo."', async () => {
    mockSession(managementUser);
    const api = mockSiteApi({ races });
    const user = userEvent.setup();
    renderRoutes('/site');
    await screen.findByRole('article', { name: '1ª Etapa' });
    await user.click(within(card('1ª Etapa')).getByRole('button', { name: 'Editar 1ª Etapa' }));
    const dialog = await screen.findByRole('dialog', { name: 'Editar corrida' });
    const title = within(dialog).getByLabelText('Título');
    await user.clear(title);
    await user.type(title, 'Etapa de abertura');
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));
    expect(await screen.findByRole('article', { name: 'Etapa de abertura' })).toBeVisible();
    expect(await inToasts().findByText('Salvo.')).toBeVisible();
    expect(api.bodies['PATCH /site/races/:id']).toEqual([{ title: 'Etapa de abertura' }]);
  });

  it('deletes a race after confirming it by name, and refreshes the list', async () => {
    mockSession(managementUser);
    const api = mockSiteApi({ races });
    const user = userEvent.setup();
    renderRoutes('/site');
    await screen.findByRole('article', { name: '2ª Etapa' });
    await user.click(within(card('2ª Etapa')).getByRole('button', { name: 'Excluir 2ª Etapa' }));
    const confirm = await screen.findByRole('alertdialog', { name: 'Excluir corrida' });
    expect(within(confirm).getByText(/2ª Etapa/)).toBeVisible();
    await user.click(within(confirm).getByRole('button', { name: 'Excluir' }));
    await waitFor(() => expect(screen.queryByRole('article', { name: '2ª Etapa' })).toBeNull());
    expect(api.calls).toContain('DELETE /site/races/:id');
  });

  it('keeps the race when the confirmation is cancelled', async () => {
    mockSession(managementUser);
    const api = mockSiteApi({ races });
    const user = userEvent.setup();
    renderRoutes('/site');
    await screen.findByRole('article', { name: '2ª Etapa' });
    await user.click(within(card('2ª Etapa')).getByRole('button', { name: 'Excluir 2ª Etapa' }));
    await user.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Cancelar' }),
    );
    expect(screen.getByRole('article', { name: '2ª Etapa' })).toBeVisible();
    expect(api.calls).not.toContain('DELETE /site/races/:id');
  });

  it('shows another year and lets management use it on the site', async () => {
    mockSession(managementUser);
    const api = mockSiteApi({
      races: [
        ...races,
        makeRace(5, { circuitYear: 2026, title: 'Etapa 2026', raceDate: '2026-04-05' }),
      ],
    });
    const user = userEvent.setup();
    renderRoutes('/site');
    await screen.findByRole('article', { name: '1ª Etapa' });
    expect(screen.getByText('Este é o ano mostrado no site.')).toBeVisible();
    await pick(user, screen.getByLabelText('Ano do circuito'), '2026');
    expect(await screen.findByRole('article', { name: 'Etapa 2026' })).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Usar este ano no site' }));
    expect(await screen.findByText('Este é o ano mostrado no site.')).toBeVisible();
    expect(await inToasts().findByText('Salvo.')).toBeVisible();
    expect(api.bodies['PATCH /site/settings']).toEqual([{ activeCircuitYear: 2026 }]);
  });

  it('copies the races of the previous year into an empty year after showing the new year', async () => {
    mockSession(managementUser);
    const api = mockSiteApi({ races });
    const user = userEvent.setup();
    renderRoutes('/site');
    await screen.findByRole('article', { name: '1ª Etapa' });
    await pick(user, screen.getByLabelText('Ano do circuito'), '2028');
    await screen.findByText('Nenhuma corrida neste ano.');
    await user.click(screen.getByRole('button', { name: 'Copiar corridas do ano anterior' }));
    const confirm = await screen.findByRole('dialog', { name: 'Copiar corridas do ano anterior' });
    expect(within(confirm).getByText(/2027/)).toBeVisible();
    expect(within(confirm).getByText(/2028/)).toBeVisible();
    await user.click(within(confirm).getByRole('button', { name: 'Copiar corridas' }));
    expect(await screen.findByRole('article', { name: '1ª Etapa' })).toBeVisible();
    expect(await inToasts().findByText('Salvo.')).toBeVisible();
    expect(api.bodies['POST /site/races/copy-year']).toEqual([{ fromYear: 2027, toYear: 2028 }]);
  });

  it('explains in Portuguese when there is nothing to copy', async () => {
    mockSession(managementUser);
    mockSiteApi({ races });
    server.use(
      http.post('*/api/site/races/copy-year', () =>
        HttpResponse.json(errorBody('year_empty', 'Year is empty'), { status: 404 }),
      ),
    );
    const user = userEvent.setup();
    renderRoutes('/site');
    await screen.findByRole('article', { name: '1ª Etapa' });
    await pick(user, screen.getByLabelText('Ano do circuito'), '2028');
    await user.click(
      await screen.findByRole('button', { name: 'Copiar corridas do ano anterior' }),
    );
    const confirm = await screen.findByRole('dialog', { name: 'Copiar corridas do ano anterior' });
    await user.click(within(confirm).getByRole('button', { name: 'Copiar corridas' }));
    expect(
      await within(confirm).findByText('O ano anterior não tem corridas para copiar.'),
    ).toBeVisible();
  });

  it('shows "Exemplo" on a sample race until management edits it', async () => {
    mockSession(managementUser);
    mockSiteApi({ races: [makeRace(1, { title: '1ª Etapa', isSample: true }), races[1]!] });
    const user = userEvent.setup();
    renderRoutes('/site');
    await screen.findByRole('article', { name: '1ª Etapa' });
    expect(within(card('1ª Etapa')).getByText('Exemplo')).toBeVisible();
    expect(within(card('2ª Etapa')).queryByText('Exemplo')).not.toBeInTheDocument();

    await user.click(within(card('1ª Etapa')).getByRole('button', { name: 'Editar 1ª Etapa' }));
    const dialog = await screen.findByRole('dialog', { name: 'Editar corrida' });
    await user.type(within(dialog).getByLabelText('Observação (opcional)'), 'Lote 1');
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await waitFor(() =>
      expect(within(card('1ª Etapa')).queryByText('Exemplo')).not.toBeInTheDocument(),
    );
  });
});
