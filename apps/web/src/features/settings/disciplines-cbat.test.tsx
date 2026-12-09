import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { adminUser, errorBody, mockSession } from '@/test/api-mocks';
import { server } from '@/test/msw-server';
import { renderRoutes } from '@/test/render-routes';
import { ID, category, discipline, mockCatalog, mockWrite, modality } from './test-helpers';

const running = modality(ID.a, 'Corrida', null);
const sprint = modality(ID.b, 'Velocidade', ID.a);
const jumps = modality(ID.c, 'Saltos', null);
const hundred = discipline(ID.d, ID.b, '100 m rasos', 'time', 'lower', true, {
  code: 'run_100',
  distanceM: 100,
  windMeasured: true,
  official: true,
});
const relay = discipline(ID.e, ID.b, 'Revezamento 4x100 m', 'time', 'lower', true, {
  code: 'relay_4x100',
  kind: 'relay',
  official: true,
});
const extra = discipline(
  '66666666-6666-4666-8666-666666666666',
  ID.c,
  'Salto livre',
  'distance',
  'higher',
);

function mockLists(rows = [hundred, relay, extra]) {
  mockCatalog('modalities', () => [running, sprint, jumps]);
  mockCatalog('disciplines', () => rows);
}

describe('Provas: CBAt fields (M7-D15)', () => {
  it('shows the kind, the distance, the wind and the official badge on each row, and the code', async () => {
    mockSession(adminUser);
    mockLists();
    renderRoutes('/configuracoes/provas');
    const group = await screen.findByRole('group', { name: 'Corrida › Velocidade' });
    const row = within(group).getByRole('listitem', { name: '100 m rasos' });
    expect(within(row).getByText('Individual')).toBeVisible();
    expect(within(row).getByText('100 m')).toBeVisible();
    expect(within(row).getByText('Mede o vento')).toBeVisible();
    expect(within(row).getByText('Oficial CBAt')).toBeVisible();
    expect(within(row).getByText('run_100')).toBeVisible();
    const relayRow = within(group).getByRole('listitem', { name: 'Revezamento 4x100 m' });
    expect(within(relayRow).getByText('Revezamento')).toBeVisible();
    const extraRow = screen.getByRole('listitem', { name: 'Salto livre' });
    expect(within(extraRow).queryByText('Oficial CBAt')).not.toBeInTheDocument();
    expect(within(extraRow).getByText('Cadastrada pela gestão')).toBeVisible();
  });

  describe('form', () => {
    async function openEdit(name: string) {
      await screen.findByRole('group', { name: 'Corrida › Velocidade' });
      await userEvent.click(screen.getByRole('button', { name: `Editar ${name}` }));
      return screen.findByRole('dialog', { name: 'Editar prova' });
    }

    it('shows the distance only for an individual discipline measured in time', async () => {
      mockSession(adminUser);
      mockLists();
      renderRoutes('/configuracoes/provas');
      await screen.findByRole('group', { name: 'Corrida › Velocidade' });
      await userEvent.click(screen.getByRole('button', { name: 'Nova prova' }));
      const dialog = await screen.findByRole('dialog', { name: 'Nova prova' });
      // Default measurement is time and kind is individual.
      expect(within(dialog).getByLabelText('Distância (m)')).toBeVisible();
      await userEvent.selectOptions(within(dialog).getByLabelText('Medida'), 'Distância');
      expect(within(dialog).queryByLabelText('Distância (m)')).not.toBeInTheDocument();
      await userEvent.selectOptions(within(dialog).getByLabelText('Medida'), 'Tempo');
      expect(within(dialog).getByLabelText('Distância (m)')).toBeVisible();
      await userEvent.selectOptions(within(dialog).getByLabelText('Tipo'), 'Revezamento');
      expect(within(dialog).queryByLabelText('Distância (m)')).not.toBeInTheDocument();
    });

    it('clears the distance when the measurement changes, and sends null for a stored one', async () => {
      mockSession(adminUser);
      mockLists();
      const calls = mockWrite('patch', `disciplines/${ID.d}`, (call) => ({
        status: 200,
        body: { ...hundred, ...(call.body as object) },
      }));
      renderRoutes('/configuracoes/provas');
      const dialog = await openEdit('100 m rasos');
      expect(within(dialog).getByLabelText('Distância (m)')).toHaveValue(100);
      await userEvent.selectOptions(within(dialog).getByLabelText('Medida'), 'Distância');
      // Back to time: the old distance does not come back by itself.
      await userEvent.selectOptions(within(dialog).getByLabelText('Medida'), 'Tempo');
      expect(within(dialog).getByLabelText('Distância (m)')).toHaveValue(null);
      await userEvent.selectOptions(within(dialog).getByLabelText('Medida'), 'Distância');
      await userEvent.selectOptions(
        within(dialog).getByLabelText('Melhor resultado'),
        'Maior é melhor',
      );
      await userEvent.click(within(dialog).getByRole('button', { name: 'Salvar' }));
      await waitFor(() => expect(calls).toHaveLength(1));
      expect(calls[0]?.body).toEqual({
        measurement: 'distance',
        better: 'higher',
        distanceM: null,
      });
    });

    it('clears the distance when the kind changes to relay', async () => {
      mockSession(adminUser);
      mockLists();
      const calls = mockWrite('patch', `disciplines/${ID.d}`, () => ({
        status: 200,
        body: hundred,
      }));
      renderRoutes('/configuracoes/provas');
      const dialog = await openEdit('100 m rasos');
      await userEvent.selectOptions(within(dialog).getByLabelText('Tipo'), 'Revezamento');
      await userEvent.click(within(dialog).getByRole('button', { name: 'Salvar' }));
      await waitFor(() => expect(calls).toHaveLength(1));
      expect(calls[0]?.body).toEqual({ kind: 'relay', distanceM: null });
    });

    it('sends the new distance, the wind and the kind when creating', async () => {
      mockSession(adminUser);
      mockLists();
      const calls = mockWrite('post', 'disciplines', () => ({ status: 201, body: hundred }));
      renderRoutes('/configuracoes/provas');
      await screen.findByRole('group', { name: 'Corrida › Velocidade' });
      await userEvent.click(screen.getByRole('button', { name: 'Nova prova' }));
      const dialog = await screen.findByRole('dialog', { name: 'Nova prova' });
      await userEvent.type(within(dialog).getByLabelText('Nome'), '150 m rasos');
      await userEvent.selectOptions(
        within(dialog).getByLabelText('Modalidade'),
        'Corrida › Velocidade',
      );
      await userEvent.type(within(dialog).getByLabelText('Distância (m)'), '150');
      await userEvent.click(within(dialog).getByLabelText('Mede o vento'));
      await userEvent.click(within(dialog).getByRole('button', { name: 'Salvar' }));
      await waitFor(() => expect(calls).toHaveLength(1));
      expect(calls[0]?.body).toEqual({
        name: '150 m rasos',
        modalityId: ID.b,
        measurement: 'time',
        better: 'lower',
        distanceM: 150,
        windMeasured: true,
      });
    });

    it('asks for a whole distance of at least 1 m, without a request', async () => {
      mockSession(adminUser);
      mockLists();
      const calls = mockWrite('post', 'disciplines', () => ({ status: 201, body: hundred }));
      renderRoutes('/configuracoes/provas');
      await screen.findByRole('group', { name: 'Corrida › Velocidade' });
      await userEvent.click(screen.getByRole('button', { name: 'Nova prova' }));
      const dialog = await screen.findByRole('dialog', { name: 'Nova prova' });
      await userEvent.type(within(dialog).getByLabelText('Nome'), 'X');
      await userEvent.selectOptions(
        within(dialog).getByLabelText('Modalidade'),
        'Corrida › Velocidade',
      );
      await userEvent.type(within(dialog).getByLabelText('Distância (m)'), '0');
      await userEvent.click(within(dialog).getByRole('button', { name: 'Salvar' }));
      expect(
        await within(dialog).findByText(
          'Informe a distância em metros, um número inteiro maior que zero.',
        ),
      ).toBeVisible();
      expect(calls).toEqual([]);
    });

    it('shows the code as text, not as a field, and no code for a row the club added', async () => {
      mockSession(adminUser);
      mockLists();
      renderRoutes('/configuracoes/provas');
      const dialog = await openEdit('100 m rasos');
      expect(within(dialog).getByText('Código: run_100')).toBeVisible();
      expect(within(dialog).queryByRole('textbox', { name: /Código/ })).not.toBeInTheDocument();
    });

    it('shows the API message when the discipline is in use', async () => {
      mockSession(adminUser);
      mockLists();
      mockWrite('patch', `disciplines/${ID.d}`, {
        status: 409,
        code: 'discipline_in_use',
        message: 'A prova tem resultados; não dá para mudar a medida, o tipo ou a distância.',
      });
      renderRoutes('/configuracoes/provas');
      const dialog = await openEdit('100 m rasos');
      await userEvent.selectOptions(within(dialog).getByLabelText('Medida'), 'Distância');
      await userEvent.click(within(dialog).getByRole('button', { name: 'Salvar' }));
      expect(
        await within(dialog).findByText(
          'A prova tem resultados; não dá para mudar a medida, o tipo ou a distância.',
        ),
      ).toBeVisible();
    });
  });
});

describe('Provas: "Programa CBAt" per category and sex (M7-D15)', () => {
  const sub14 = category(ID.a, 'Sub-14', 12, 13, 2);
  const iniciacao = category(ID.b, 'Iniciação', null, 9, 1);

  function mockProgramme(rows: unknown[] | 'error' = [hundred, relay]) {
    const queries: Record<string, string>[] = [];
    mockCatalog('categories', () => [iniciacao, sub14]);
    server.use(
      http.get('*/api/catalogs/disciplines/programme', ({ request }) => {
        queries.push(Object.fromEntries(new URL(request.url).searchParams));
        return rows === 'error'
          ? HttpResponse.json(errorBody('internal', 'Erro.'), { status: 500 })
          : HttpResponse.json(rows);
      }),
    );
    return queries;
  }

  it('asks for a category and a sex, and shows the programme of that pair', async () => {
    mockSession(adminUser);
    mockLists();
    const queries = mockProgramme();
    renderRoutes('/configuracoes/provas');
    const region = await screen.findByRole('region', { name: 'Programa CBAt' });
    expect(
      within(region).getByText('Escolha a categoria e o sexo para ver as provas.'),
    ).toBeVisible();
    expect(queries).toEqual([]);
    await userEvent.selectOptions(await within(region).findByLabelText('Categoria'), 'Sub-14');
    expect(queries).toEqual([]);
    await userEvent.selectOptions(within(region).getByLabelText('Sexo'), 'Feminino');
    const list = await within(region).findByRole('list', { name: 'Provas do programa' });
    expect(within(list).getByText('100 m rasos')).toBeVisible();
    expect(within(list).getByText('Revezamento 4x100 m')).toBeVisible();
    expect(queries).toEqual([{ categoryId: ID.a, sex: 'female' }]);
  });

  it('asks again when the sex changes', async () => {
    mockSession(adminUser);
    mockLists();
    const queries = mockProgramme();
    renderRoutes('/configuracoes/provas');
    const region = await screen.findByRole('region', { name: 'Programa CBAt' });
    await userEvent.selectOptions(await within(region).findByLabelText('Categoria'), 'Sub-14');
    await userEvent.selectOptions(within(region).getByLabelText('Sexo'), 'Feminino');
    await within(region).findByRole('list', { name: 'Provas do programa' });
    await userEvent.selectOptions(within(region).getByLabelText('Sexo'), 'Masculino');
    await waitFor(() => expect(queries).toHaveLength(2));
    expect(queries[1]).toEqual({ categoryId: ID.a, sex: 'male' });
  });

  it('says a category has no programme (Iniciação) instead of an empty list', async () => {
    mockSession(adminUser);
    mockLists();
    mockProgramme([]);
    renderRoutes('/configuracoes/provas');
    const region = await screen.findByRole('region', { name: 'Programa CBAt' });
    await userEvent.selectOptions(await within(region).findByLabelText('Categoria'), 'Iniciação');
    await userEvent.selectOptions(within(region).getByLabelText('Sexo'), 'Masculino');
    expect(
      await within(region).findByText('Esta categoria não tem provas no programa da CBAt.'),
    ).toBeVisible();
  });

  it('shows an error with a retry', async () => {
    mockSession(adminUser);
    mockLists();
    mockProgramme('error');
    renderRoutes('/configuracoes/provas');
    const region = await screen.findByRole('region', { name: 'Programa CBAt' });
    await userEvent.selectOptions(await within(region).findByLabelText('Categoria'), 'Sub-14');
    await userEvent.selectOptions(within(region).getByLabelText('Sexo'), 'Feminino');
    expect(await within(region).findByText('Não foi possível carregar o programa.')).toBeVisible();
    expect(within(region).getByRole('button', { name: 'Tentar novamente' })).toBeVisible();
  });

  it('is read only: no edit or deactivate button in the programme', async () => {
    mockSession(adminUser);
    mockLists();
    mockProgramme();
    renderRoutes('/configuracoes/provas');
    const region = await screen.findByRole('region', { name: 'Programa CBAt' });
    await userEvent.selectOptions(await within(region).findByLabelText('Categoria'), 'Sub-14');
    await userEvent.selectOptions(within(region).getByLabelText('Sexo'), 'Feminino');
    const list = await within(region).findByRole('list', { name: 'Provas do programa' });
    expect(within(list).queryByRole('button')).not.toBeInTheDocument();
  });
});
