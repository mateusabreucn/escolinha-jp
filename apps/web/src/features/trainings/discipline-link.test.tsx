import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Training, TrainingItem } from '@escolinha/api-client';
import { mockSession } from '@/test/api-mocks';
import { server } from '@/test/msw-server';
import { renderRoutes } from '@/test/render-routes';
import {
  COPY_ID,
  TRAINING_ID,
  block,
  discipline,
  errorBody,
  item,
  managementOnlyUser,
  mockDisciplines,
  mockTraining,
  otherCoachUser,
  ownerUser,
  training,
} from './test-fixtures';

const PATH = `/treinos/${TRAINING_ID}`;
const FIELD = 'Prova (para recordes)';
const ITEM_ID = '00000000-0000-4000-8000-00000000000a';

const flat100 = discipline();
const flat200 = discipline({
  id: '20000000-0000-4000-8000-000000000002',
  name: '200 m rasos',
  distanceM: 200,
});
const hurdlesLow = discipline({
  id: '20000000-0000-4000-8000-000000000003',
  code: 'hurdles_100_076',
  name: '100 m com barreiras (0,76 m)',
  distanceM: null,
});
const hurdlesHigh = discipline({
  id: '20000000-0000-4000-8000-000000000004',
  code: 'hurdles_100_084',
  name: '100 m com barreiras (0,84 m)',
  distanceM: null,
});
const longJump = discipline({
  id: '20000000-0000-4000-8000-000000000005',
  code: 'long_jump',
  name: 'Salto em distância',
  measurement: 'distance',
  better: 'higher',
  distanceM: null,
});
const relay = discipline({
  id: '20000000-0000-4000-8000-000000000006',
  name: '4x100 m',
  kind: 'relay',
  distanceM: null,
});
const retired = discipline({
  id: '20000000-0000-4000-8000-000000000007',
  name: '75 m rasos',
  distanceM: 75,
  active: false,
});
const CATALOG = [flat100, flat200, hurdlesLow, hurdlesHigh, longJump, relay, retired];

function sprint(overrides: Partial<TrainingItem> = {}): TrainingItem {
  return item({
    id: ITEM_ID,
    exercise: 'Tiros',
    distance: '100 m',
    recordsResult: true,
    resultMeasurement: 'time',
    ...overrides,
  });
}

function oneItem(overrides: Partial<TrainingItem> = {}, rest: Partial<Training> = {}): Training {
  return training({ blocks: [block({ kind: 'main', items: [sprint(overrides)] })], ...rest });
}

function mockSaves(result: Training = training()) {
  const contents: { blocks: { items: Record<string, unknown>[] }[] }[] = [];
  server.use(
    http.patch('*/api/trainings/:id', () => HttpResponse.json(result)),
    http.put('*/api/trainings/:id/content', async ({ request }) => {
      contents.push((await request.json()) as (typeof contents)[number]);
      return HttpResponse.json(result);
    }),
  );
  return contents;
}

/** `PUT /trainings/:id/items/:itemId/discipline`; a success is visible on the next read. */
function mockLink(box: { training: Training }, refusal?: { code: string; status: number }) {
  const calls: { itemId: string; body: { disciplineId: string | null } }[] = [];
  server.use(
    http.put('*/api/trainings/:id/items/:itemId/discipline', async ({ request, params }) => {
      const body = (await request.json()) as { disciplineId: string | null };
      calls.push({ itemId: String(params.itemId), body });
      if (refusal) {
        return HttpResponse.json(errorBody(refusal.code, 'API text'), { status: refusal.status });
      }
      box.training = {
        ...box.training,
        blocks: box.training.blocks.map((b) => ({
          ...b,
          items: b.items.map((i) => (i.id === params.itemId ? { ...i, ...body } : i)),
        })),
      };
      return HttpResponse.json(sprint(body));
    }),
  );
  return calls;
}

type User = ReturnType<typeof userEvent.setup>;

async function openItem(user: User, name = 'Tiros') {
  await user.click(await screen.findByRole('button', { name: `Editar ${name}` }));
  return screen.findByRole('dialog', { name: 'Editar item' });
}

const saveItem = (user: User, dialog: HTMLElement) =>
  user.click(within(dialog).getByRole('button', { name: 'Salvar item' }));

async function saveTraining(user: User) {
  await user.click(screen.getByRole('button', { name: 'Salvar treino' }));
  expect(await screen.findByText('Treino salvo.')).toBeVisible();
}

const optionNames = (select: HTMLElement) =>
  within(select)
    .getAllByRole('option')
    .map((option) => option.textContent);

beforeEach(() => mockSession(ownerUser));

describe('Prova (para recordes) in the item sheet', () => {
  beforeEach(() => mockDisciplines(CATALOG));

  it('appears only on an item that records a result', async () => {
    const user = userEvent.setup();
    mockTraining(oneItem({ recordsResult: false, resultMeasurement: null }));
    renderRoutes(PATH);

    const dialog = await openItem(user);
    expect(within(dialog).queryByLabelText(FIELD)).not.toBeInTheDocument();
    await user.click(within(dialog).getByLabelText('Registrar resultado'));
    expect(within(dialog).queryByLabelText(FIELD)).not.toBeInTheDocument();
    await user.selectOptions(within(dialog).getByLabelText('O que medir'), 'Tempo');
    expect(await within(dialog).findByLabelText(FIELD)).toBeVisible();
  });

  it('offers only active individual disciplines of the same measurement', async () => {
    const user = userEvent.setup();
    mockTraining(oneItem({ distance: null }));
    renderRoutes(PATH);

    const select = await within(await openItem(user)).findByLabelText(FIELD);
    await waitFor(() =>
      expect(optionNames(select)).toEqual([
        'Nenhuma prova',
        flat100.name,
        flat200.name,
        hurdlesLow.name,
        hurdlesHigh.name,
      ]),
    );
  });

  it('never offers a deactivated discipline to management for a new link', async () => {
    const user = userEvent.setup();
    mockSession(managementOnlyUser);
    mockTraining(oneItem({ distance: null }));
    renderRoutes(PATH);

    const select = await within(await openItem(user)).findByLabelText(FIELD);

    expect(optionNames(select)).not.toContain(`${retired.name} (desativada)`);
    expect(optionNames(select)).not.toContain(retired.name);
  });

  it('pre-selects the one exact suggestion and does not save it unconfirmed', async () => {
    const user = userEvent.setup();
    mockTraining(oneItem());
    const contents = mockSaves();
    renderRoutes(PATH);

    const dialog = await openItem(user);
    expect(await within(dialog).findByText(`Sugestão: ${flat100.name} — confirmar?`)).toBeVisible();
    expect(within(dialog).getByLabelText(FIELD)).toHaveValue(flat100.id);
    await saveItem(user, dialog);
    await saveTraining(user);

    expect(contents[0]?.blocks[0]?.items[0]).toHaveProperty('disciplineId', null);
  });

  it('saves the suggestion once the coach confirms it', async () => {
    const user = userEvent.setup();
    mockTraining(oneItem());
    const contents = mockSaves();
    renderRoutes(PATH);

    const dialog = await openItem(user);
    await user.click(await within(dialog).findByRole('button', { name: 'Confirmar prova' }));
    expect(within(dialog).queryByText(/^Sugestão:/)).not.toBeInTheDocument();
    await saveItem(user, dialog);
    const row = screen.getByRole('listitem', { name: 'Tiros' });
    expect(within(row).getByText(`${FIELD}: ${flat100.name}`)).toBeVisible();
    await saveTraining(user);

    expect(contents[0]?.blocks[0]?.items[0]).toHaveProperty('disciplineId', flat100.id);
  });

  it('lets the coach refuse the suggestion', async () => {
    const user = userEvent.setup();
    mockTraining(oneItem());
    renderRoutes(PATH);

    const dialog = await openItem(user);
    const select = await within(dialog).findByLabelText(FIELD);
    await waitFor(() => expect(select).toHaveValue(flat100.id));
    await user.selectOptions(select, 'Nenhuma prova');

    expect(select).toHaveValue('');
    expect(within(dialog).queryByText(/^Sugestão:/)).not.toBeInTheDocument();
  });

  it('lists several candidates without choosing one', async () => {
    const user = userEvent.setup();
    mockTraining(oneItem({ exercise: 'Barreiras' }));
    const contents = mockSaves();
    renderRoutes(PATH);

    const dialog = await openItem(user, 'Barreiras');
    const list = await within(dialog).findByRole('list', { name: 'Provas sugeridas' });
    expect(
      within(list)
        .getAllByRole('button')
        .map((b) => b.textContent),
    ).toEqual([hurdlesLow.name, hurdlesHigh.name]);
    expect(within(dialog).getByLabelText(FIELD)).toHaveValue('');
    await user.click(within(list).getByRole('button', { name: hurdlesHigh.name }));
    expect(within(dialog).getByLabelText(FIELD)).toHaveValue(hurdlesHigh.id);
    await saveItem(user, dialog);
    await saveTraining(user);

    expect(contents[0]?.blocks[0]?.items[0]).toHaveProperty('disciplineId', hurdlesHigh.id);
  });

  it('leaves the field empty when nothing matches', async () => {
    const user = userEvent.setup();
    mockTraining(oneItem({ distance: null }));
    renderRoutes(PATH);

    const dialog = await openItem(user);
    expect(await within(dialog).findByLabelText(FIELD)).toHaveValue('');
    expect(within(dialog).queryByText(/^Sugestão:/)).not.toBeInTheDocument();
    expect(within(dialog).queryByRole('list', { name: 'Provas sugeridas' })).toBeNull();
  });

  it('keeps the stored link of every item when the training is saved untouched', async () => {
    const user = userEvent.setup();
    mockTraining(oneItem({ disciplineId: flat200.id }));
    const contents = mockSaves();
    renderRoutes(PATH);

    expect(await screen.findByText(`${FIELD}: ${flat200.name}`)).toBeVisible();
    await saveTraining(user);

    expect(contents[0]?.blocks[0]?.items[0]).toHaveProperty('disciplineId', flat200.id);
  });

  it('sends null to clear a link', async () => {
    const user = userEvent.setup();
    mockTraining(oneItem({ disciplineId: flat100.id }));
    const contents = mockSaves();
    renderRoutes(PATH);

    const dialog = await openItem(user);
    await user.selectOptions(await within(dialog).findByLabelText(FIELD), 'Nenhuma prova');
    await saveItem(user, dialog);
    await saveTraining(user);

    expect(contents[0]?.blocks[0]?.items[0]).toHaveProperty('disciplineId', null);
  });

  it('drops the link when the item stops recording results', async () => {
    const user = userEvent.setup();
    mockTraining(oneItem({ disciplineId: flat100.id }));
    const contents = mockSaves();
    renderRoutes(PATH);

    const dialog = await openItem(user);
    await user.click(within(dialog).getByLabelText('Registrar resultado'));
    await saveItem(user, dialog);
    await saveTraining(user);

    expect(contents[0]?.blocks[0]?.items[0]).not.toHaveProperty('disciplineId');
  });

  it('does not bring the link back when recording is turned on again', async () => {
    const user = userEvent.setup();
    mockTraining(oneItem({ disciplineId: flat200.id, distance: null }));
    const contents = mockSaves();
    renderRoutes(PATH);

    const dialog = await openItem(user);
    await user.click(within(dialog).getByLabelText('Registrar resultado'));
    await user.click(within(dialog).getByLabelText('Registrar resultado'));
    await user.selectOptions(within(dialog).getByLabelText('O que medir'), 'Tempo');
    await saveItem(user, dialog);
    await saveTraining(user);

    expect(contents[0]?.blocks[0]?.items[0]).toHaveProperty('disciplineId', null);
  });

  it('drops the link when the measurement changes', async () => {
    const user = userEvent.setup();
    mockTraining(oneItem({ disciplineId: flat100.id, distance: null }));
    const contents = mockSaves();
    renderRoutes(PATH);

    const dialog = await openItem(user);
    await user.selectOptions(within(dialog).getByLabelText('O que medir'), 'Distância');
    expect(await within(dialog).findByLabelText(FIELD)).toHaveValue('');
    await saveItem(user, dialog);
    await saveTraining(user);

    expect(contents[0]?.blocks[0]?.items[0]).toHaveProperty('disciplineId', null);
  });

  it('does not offer the old link under another measurement', async () => {
    const user = userEvent.setup();
    mockTraining(oneItem({ disciplineId: flat100.id, distance: null }));
    renderRoutes(PATH);

    const dialog = await openItem(user);
    await user.selectOptions(within(dialog).getByLabelText('O que medir'), 'Distância');
    const select = await within(dialog).findByLabelText(FIELD);

    await waitFor(() => expect(optionNames(select)).toEqual(['Nenhuma prova', longJump.name]));
  });

  it('suggests again once the measurement changes', async () => {
    const user = userEvent.setup();
    mockTraining(oneItem({ exercise: 'Salto em distância', distance: '100 m' }));
    renderRoutes(PATH);

    const dialog = await openItem(user, 'Salto em distância');
    const select = await within(dialog).findByLabelText(FIELD);
    await waitFor(() => expect(select).toHaveValue(flat100.id));
    await user.selectOptions(select, 'Nenhuma prova');
    await user.selectOptions(within(dialog).getByLabelText('O que medir'), 'Distância');

    expect(
      await within(dialog).findByText(`Sugestão: ${longJump.name} — confirmar?`),
    ).toBeVisible();
  });

  it('links a new item in a new training', async () => {
    const user = userEvent.setup();
    let body: { blocks?: { items: Record<string, unknown>[] }[] } = {};
    mockTraining();
    server.use(
      http.post('*/api/trainings', async ({ request }) => {
        body = (await request.json()) as typeof body;
        return HttpResponse.json(training(), { status: 201 });
      }),
    );
    renderRoutes('/treinos/novo');

    await user.type(await screen.findByLabelText('Título'), 'Velocidade');
    await user.click(screen.getByRole('button', { name: 'Adicionar item em Parte principal' }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText('Exercício'), 'Tiros de 100 m');
    await user.click(within(dialog).getByLabelText('Registrar resultado'));
    await user.selectOptions(within(dialog).getByLabelText('O que medir'), 'Tempo');
    await user.click(await within(dialog).findByRole('button', { name: 'Confirmar prova' }));
    await user.click(within(dialog).getByRole('button', { name: 'Adicionar item' }));
    await user.click(screen.getByRole('button', { name: 'Criar treino' }));

    await waitFor(() => expect(body.blocks?.[0]?.items[0]?.disciplineId).toBe(flat100.id));
  });

  it('keeps the links through "Duplicar" and the next save of the copy', async () => {
    const user = userEvent.setup();
    const copy = oneItem({ disciplineId: flat200.id }, { id: COPY_ID, title: 'Cópia' });
    mockTraining(oneItem({ disciplineId: flat200.id }));
    const contents = mockSaves(copy);
    server.use(
      http.post('*/api/trainings/:id/duplicate', () => HttpResponse.json(copy, { status: 201 })),
      http.get(`*/api/trainings/${COPY_ID}`, () => HttpResponse.json(copy)),
    );
    renderRoutes(PATH);

    await user.click(await screen.findByRole('button', { name: 'Duplicar' }));
    await waitFor(() => expect(screen.getByLabelText('Título')).toHaveValue('Cópia'));
    await saveTraining(user);

    expect(contents[0]?.blocks[0]?.items[0]).toHaveProperty('disciplineId', flat200.id);
  });

  it.each([
    ['discipline_not_found', 400, 'Uma das provas escolhidas não existe mais.'],
    ['discipline_inactive', 409, 'Uma das provas escolhidas foi desativada.'],
    ['discipline_not_linkable', 400, 'Uma das provas escolhidas não vale para recordes de treino.'],
    ['discipline_measurement_mismatch', 400, 'Uma das provas escolhidas é medida de outro jeito'],
  ])('explains %s when the training is saved', async (code, status, message) => {
    const user = userEvent.setup();
    mockTraining(oneItem({ disciplineId: flat100.id }));
    mockSaves();
    server.use(
      http.put('*/api/trainings/:id/content', () =>
        HttpResponse.json(errorBody(code, 'API text'), { status }),
      ),
    );
    renderRoutes(PATH);

    await user.click(await screen.findByRole('button', { name: 'Salvar treino' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(message);
    expect(screen.queryByText('API text')).not.toBeInTheDocument();
  });
});

describe('A link to a deactivated discipline', () => {
  it('is kept and shown by a coach, who cannot read its name', async () => {
    const user = userEvent.setup();
    const urls = mockDisciplines(CATALOG);
    mockTraining(oneItem({ disciplineId: retired.id }));
    const contents = mockSaves();
    renderRoutes(PATH);

    expect(await screen.findByText(`${FIELD}: Prova desativada`)).toBeVisible();
    const dialog = await openItem(user);
    const select = within(dialog).getByLabelText(FIELD);
    expect(select).toHaveValue(retired.id);
    expect(within(dialog).queryByText(/^Sugestão:/)).not.toBeInTheDocument();
    await user.selectOptions(select, flat100.name);
    await user.selectOptions(select, 'Prova desativada');
    await saveItem(user, dialog);
    await saveTraining(user);

    expect(contents[0]?.blocks[0]?.items[0]).toHaveProperty('disciplineId', retired.id);
    expect(urls.every((url) => !url.searchParams.has('includeInactive'))).toBe(true);
  });

  it('is shown by name to management', async () => {
    mockSession(managementOnlyUser);
    mockDisciplines(CATALOG);
    mockTraining(oneItem({ disciplineId: retired.id }));
    renderRoutes(PATH);

    expect(await screen.findByText(`${FIELD}: ${retired.name} (desativada)`)).toBeVisible();
  });
});

describe('When the disciplines cannot be read', () => {
  it('shows loading, then an error with retry, and still saves the stored link', async () => {
    const user = userEvent.setup();
    mockTraining(oneItem({ disciplineId: flat100.id }));
    const contents = mockSaves();
    server.use(
      http.get('*/api/catalogs/disciplines', () =>
        HttpResponse.json(errorBody('internal', 'x'), { status: 500 }),
      ),
    );
    renderRoutes(PATH);

    const dialog = await openItem(user);
    const alert = await within(dialog).findByRole('alert');
    expect(alert).toHaveTextContent('Não foi possível carregar as provas.');
    mockDisciplines(CATALOG);
    await user.click(within(alert).getByRole('button', { name: 'Tentar novamente' }));
    expect(await within(dialog).findByLabelText(FIELD)).toHaveValue(flat100.id);
    await saveItem(user, dialog);
    await saveTraining(user);

    expect(contents[0]?.blocks[0]?.items[0]).toHaveProperty('disciplineId', flat100.id);
  });

  it('shows a loading line while they are on their way', async () => {
    const user = userEvent.setup();
    mockTraining(oneItem({ disciplineId: flat100.id }));
    server.use(http.get('*/api/catalogs/disciplines', () => new Promise<never>(() => undefined)));
    renderRoutes(PATH);

    const dialog = await openItem(user);

    expect(within(dialog).getByRole('status')).toHaveTextContent('Carregando provas…');
    expect(within(dialog).queryByRole('combobox', { name: FIELD })).not.toBeInTheDocument();
  });
});

describe('On a locked training', () => {
  const locked = (overrides: Partial<TrainingItem> = {}) =>
    oneItem(overrides, { locked: true, inUse: true });

  beforeEach(() => mockDisciplines(CATALOG));

  it.each([
    ['the owner', ownerUser],
    ['management', managementOnlyUser],
  ])('lets %s change the link through the item route', async (_, who) => {
    const user = userEvent.setup();
    mockSession(who);
    const box = mockTraining(locked({ disciplineId: flat100.id }));
    const calls = mockLink(box);
    renderRoutes(PATH);

    const select = await screen.findByLabelText(FIELD);
    await waitFor(() => expect(select).toHaveValue(flat100.id));
    expect(screen.queryByRole('button', { name: 'Salvar prova' })).not.toBeInTheDocument();
    await user.selectOptions(select, flat200.name);
    expect(calls).toEqual([]);
    await user.click(screen.getByRole('button', { name: 'Salvar prova' }));

    expect(await screen.findByText('Prova salva.')).toBeVisible();
    expect(calls).toEqual([{ itemId: ITEM_ID, body: { disciplineId: flat200.id } }]);
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Salvar prova' })).not.toBeInTheDocument(),
    );
  });

  it('clears the link with null', async () => {
    const user = userEvent.setup();
    const box = mockTraining(locked({ disciplineId: flat100.id }));
    const calls = mockLink(box);
    renderRoutes(PATH);

    const select = await screen.findByLabelText(FIELD);
    await waitFor(() => expect(select).toHaveValue(flat100.id));
    await user.selectOptions(select, 'Nenhuma prova');
    await user.click(screen.getByRole('button', { name: 'Salvar prova' }));

    expect(await screen.findByText('Prova salva.')).toBeVisible();
    expect(calls).toEqual([{ itemId: ITEM_ID, body: { disciplineId: null } }]);
    expect(select).toHaveValue('');
  });

  it('saves a suggestion only when it is confirmed', async () => {
    const user = userEvent.setup();
    const box = mockTraining(locked());
    const calls = mockLink(box);
    renderRoutes(PATH);

    expect(await screen.findByText(`Sugestão: ${flat100.name} — confirmar?`)).toBeVisible();
    expect(screen.getByLabelText(FIELD)).toHaveValue(flat100.id);
    expect(calls).toEqual([]);
    await user.click(screen.getByRole('button', { name: 'Confirmar prova' }));

    expect(await screen.findByText('Prova salva.')).toBeVisible();
    expect(calls).toEqual([{ itemId: ITEM_ID, body: { disciplineId: flat100.id } }]);
  });

  it('gives no field to an item that records nothing', async () => {
    mockTraining(
      training({
        locked: true,
        blocks: [
          block({
            kind: 'main',
            items: [item({ exercise: 'Alongamento' }), sprint({ position: 2 })],
          }),
        ],
      }),
    );
    renderRoutes(PATH);

    await screen.findByRole('button', { name: 'Confirmar prova' });

    expect(screen.getAllByLabelText(FIELD)).toHaveLength(1);
    expect(screen.queryByText('Carregando provas…')).not.toBeInTheDocument();
  });

  it.each([
    ['discipline_not_found', 400, 'Uma das provas escolhidas não existe mais.'],
    ['discipline_inactive', 409, 'Uma das provas escolhidas foi desativada.'],
    ['discipline_not_linkable', 400, 'Uma das provas escolhidas não vale para recordes de treino.'],
    ['discipline_measurement_mismatch', 400, 'Uma das provas escolhidas é medida de outro jeito'],
    ['training_item_not_found', 404, 'Este exercício não está mais no treino.'],
    ['internal', 500, 'Não foi possível salvar a prova. Tente novamente.'],
  ])('explains %s', async (code, status, message) => {
    const user = userEvent.setup();
    const box = mockTraining(locked());
    mockLink(box, { code, status });
    renderRoutes(PATH);

    await user.click(await screen.findByRole('button', { name: 'Confirmar prova' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(message);
    expect(screen.queryByText('API text')).not.toBeInTheDocument();
    expect(screen.queryByText('Prova salva.')).not.toBeInTheDocument();
  });

  it('drops the refusal once another discipline is chosen', async () => {
    const user = userEvent.setup();
    const box = mockTraining(locked());
    mockLink(box, { code: 'discipline_inactive', status: 409 });
    renderRoutes(PATH);

    await user.click(await screen.findByRole('button', { name: 'Confirmar prova' }));
    expect(await screen.findByRole('alert')).toBeVisible();
    await user.selectOptions(screen.getByLabelText(FIELD), flat200.name);

    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
  });

  it('gives no control to a coach who cannot edit the training', async () => {
    mockSession(otherCoachUser);
    mockTraining(locked());
    renderRoutes(PATH);

    expect(await screen.findByText('Tiros')).toBeVisible();
    // Long enough for the catalogue to arrive, if the screen had asked for it.
    await expect(screen.findByLabelText(FIELD, {}, { timeout: 500 })).rejects.toThrow();
    expect(screen.queryByRole('button', { name: 'Confirmar prova' })).not.toBeInTheDocument();
  });
});
