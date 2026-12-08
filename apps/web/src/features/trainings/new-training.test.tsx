import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';
import { mockSession } from '@/test/api-mocks';
import { server } from '@/test/msw-server';
import { renderRoutes } from '@/test/render-routes';
import {
  TRAINING_ID,
  errorBody,
  managementCoachUser,
  managementOnlyUser,
  mockDisciplines,
  mockLibrary,
  mockTraining,
  ownerUser,
  training,
} from './test-fixtures';

type User = ReturnType<typeof userEvent.setup>;

beforeEach(() => {
  mockSession(ownerUser);
  mockDisciplines([]);
});

/** `POST /api/trainings` answers 201 with a training and records every body. */
function mockCreate() {
  const bodies: unknown[] = [];
  server.use(
    http.post('*/api/trainings', async ({ request }) => {
      bodies.push(await request.json());
      return HttpResponse.json(training({ blocks: [] }), { status: 201 });
    }),
  );
  return bodies;
}

async function openNew() {
  const rendered = renderRoutes('/treinos/novo');
  await screen.findByRole('heading', { name: 'Novo treino' });
  return rendered;
}

async function addItem(
  user: User,
  block: string,
  fields: { exercise: string; sets?: string; reps?: string; measurement?: string },
) {
  await user.click(await screen.findByRole('button', { name: `Adicionar item em ${block}` }));
  const dialog = await screen.findByRole('dialog', { name: `Novo item em ${block}` });
  await user.type(within(dialog).getByLabelText('Exercício'), fields.exercise);
  if (fields.sets) await user.type(within(dialog).getByLabelText('Séries'), fields.sets);
  if (fields.reps) await user.type(within(dialog).getByLabelText('Repetições'), fields.reps);
  if (fields.measurement) {
    await user.click(within(dialog).getByLabelText('Registrar resultado'));
    await user.selectOptions(within(dialog).getByLabelText('O que medir'), fields.measurement);
  }
  await user.click(within(dialog).getByRole('button', { name: 'Adicionar item' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
}

describe('New training', () => {
  it('shows the four blocks in order, each with its own button to add an item', async () => {
    await openNew();

    const headings = screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent);
    expect(headings).toEqual(['Aquecimento', 'Educativos', 'Parte principal', 'Volta à calma']);
    for (const block of headings) {
      expect(screen.getByRole('button', { name: `Adicionar item em ${block}` })).toBeVisible();
    }
  });

  it('sends the title, goal, notes and the full content, and opens the saved training', async () => {
    const user = userEvent.setup();
    const bodies = mockCreate();
    mockTraining(training({ blocks: [] }));
    const { router } = await openNew();

    await user.type(screen.getByLabelText('Título'), 'Velocidade e saída');
    await user.type(screen.getByLabelText('Objetivo'), 'Melhorar a saída');
    await user.type(screen.getByLabelText('Observações'), 'Levar cones');
    await addItem(user, 'Aquecimento', { exercise: 'Corrida leve' });
    await addItem(user, 'Parte principal', {
      exercise: 'Tiros de 60 m',
      sets: '6',
      reps: '1',
      measurement: 'time',
    });
    await user.click(screen.getByRole('button', { name: 'Criar treino' }));

    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0]).toEqual({
      title: 'Velocidade e saída',
      goal: 'Melhorar a saída',
      notes: 'Levar cones',
      mode: 'prescribed',
      blocks: [
        {
          kind: 'warmup',
          position: 1,
          items: [
            {
              position: 1,
              exercise: 'Corrida leve',
              sets: null,
              reps: null,
              distance: null,
              target: null,
              rest: null,
              notes: null,
              recordsResult: false,
            },
          ],
        },
        {
          kind: 'main',
          position: 2,
          items: [
            {
              position: 1,
              exercise: 'Tiros de 60 m',
              sets: 6,
              reps: '1',
              distance: null,
              target: null,
              rest: null,
              notes: null,
              recordsResult: true,
              resultMeasurement: 'time',
              disciplineId: null,
            },
          ],
        },
      ],
    });
    await waitFor(() => expect(router.state.location.pathname).toBe(`/treinos/${TRAINING_ID}`));
  });

  it('refuses a result without a measurement and offers only Tempo, Distância and Altura', async () => {
    const user = userEvent.setup();
    await openNew();

    await user.click(screen.getByRole('button', { name: 'Adicionar item em Parte principal' }));
    const dialog = await screen.findByRole('dialog', { name: 'Novo item em Parte principal' });
    await user.type(within(dialog).getByLabelText('Exercício'), 'Tiros de 60 m');
    await user.click(within(dialog).getByLabelText('Registrar resultado'));

    const options = within(within(dialog).getByLabelText('O que medir'))
      .getAllByRole('option')
      .map((option) => option.textContent);
    expect(options).toEqual(['Escolha…', 'Tempo', 'Distância', 'Altura']);

    await user.click(within(dialog).getByRole('button', { name: 'Adicionar item' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'Escolha o que medir: tempo, distância ou altura.',
    );
    expect(screen.getByRole('dialog', { name: 'Novo item em Parte principal' })).toBeVisible();

    await user.selectOptions(within(dialog).getByLabelText('O que medir'), 'Altura');
    await user.click(within(dialog).getByRole('button', { name: 'Adicionar item' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    const row = screen.getByRole('listitem', { name: 'Tiros de 60 m' });
    expect(within(row).getByText(/Registra resultado: Altura/)).toBeVisible();
  });

  it('drops the measurement when "Registrar resultado" is unchecked again', async () => {
    const user = userEvent.setup();
    const bodies = mockCreate();
    mockTraining(training({ blocks: [] }));
    await openNew();

    await user.type(screen.getByLabelText('Título'), 'Treino');
    await user.click(screen.getByRole('button', { name: 'Adicionar item em Aquecimento' }));
    const dialog = await screen.findByRole('dialog', { name: 'Novo item em Aquecimento' });
    await user.type(within(dialog).getByLabelText('Exercício'), 'Trote');
    await user.click(within(dialog).getByLabelText('Registrar resultado'));
    await user.selectOptions(within(dialog).getByLabelText('O que medir'), 'Tempo');
    await user.click(within(dialog).getByLabelText('Registrar resultado'));
    expect(within(dialog).queryByLabelText('O que medir')).not.toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Adicionar item' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await user.click(screen.getByRole('button', { name: 'Criar treino' }));

    await waitFor(() => expect(bodies).toHaveLength(1));
    const item = (bodies[0] as { blocks: { items: Record<string, unknown>[] }[] }).blocks[0]
      ?.items[0];
    expect(item).toMatchObject({ recordsResult: false });
    expect(item).not.toHaveProperty('resultMeasurement');
  });

  it('asks for the exercise name before adding an item', async () => {
    const user = userEvent.setup();
    await openNew();

    await user.click(screen.getByRole('button', { name: 'Adicionar item em Educativos' }));
    const dialog = await screen.findByRole('dialog', { name: 'Novo item em Educativos' });
    await user.click(within(dialog).getByRole('button', { name: 'Adicionar item' }));

    expect(await within(dialog).findByText('Informe o nome do exercício.')).toBeVisible();
    expect(within(dialog).getByLabelText('Exercício')).toHaveAccessibleDescription(
      'Informe o nome do exercício.',
    );
  });

  it('closes the sheet with "Cancelar" and adds nothing', async () => {
    const user = userEvent.setup();
    await openNew();

    await user.click(screen.getByRole('button', { name: 'Adicionar item em Aquecimento' }));
    const dialog = await screen.findByRole('dialog', { name: 'Novo item em Aquecimento' });
    await user.type(within(dialog).getByLabelText('Exercício'), 'Trote');
    await user.click(within(dialog).getByRole('button', { name: 'Cancelar' }));

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.queryByRole('listitem', { name: 'Trote' })).not.toBeInTheDocument();
  });

  it('reorders items with the up and down buttons and numbers the positions on save', async () => {
    const user = userEvent.setup();
    const bodies = mockCreate();
    mockTraining(training({ blocks: [] }));
    await openNew();

    await user.type(screen.getByLabelText('Título'), 'Treino');
    await addItem(user, 'Aquecimento', { exercise: 'Primeiro' });
    await addItem(user, 'Aquecimento', { exercise: 'Segundo' });
    await addItem(user, 'Aquecimento', { exercise: 'Terceiro' });

    expect(screen.getByRole('button', { name: 'Subir Primeiro' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Descer Terceiro' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Descer Primeiro' }));
    await user.click(screen.getByRole('button', { name: 'Subir Terceiro' }));

    const names = within(screen.getByRole('list', { name: 'Itens de Aquecimento' }))
      .getAllByRole('listitem')
      .map((li) => li.getAttribute('aria-label'));
    expect(names).toEqual(['Segundo', 'Terceiro', 'Primeiro']);

    await user.click(screen.getByRole('button', { name: 'Criar treino' }));
    await waitFor(() => expect(bodies).toHaveLength(1));
    const items = (
      bodies[0] as { blocks: { items: { position: number; exercise: string }[] }[] }
    ).blocks[0]?.items.map(({ position, exercise }) => [position, exercise]);
    expect(items).toEqual([
      [1, 'Segundo'],
      [2, 'Terceiro'],
      [3, 'Primeiro'],
    ]);
  });

  it('edits and removes an item', async () => {
    const user = userEvent.setup();
    await openNew();
    await addItem(user, 'Aquecimento', { exercise: 'Trote' });

    await user.click(screen.getByRole('button', { name: 'Editar Trote' }));
    const dialog = await screen.findByRole('dialog', { name: 'Editar item' });
    const name = within(dialog).getByLabelText('Exercício');
    expect(name).toHaveValue('Trote');
    await user.clear(name);
    await user.type(name, 'Trote leve');
    await user.click(within(dialog).getByRole('button', { name: 'Salvar item' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getByRole('listitem', { name: 'Trote leve' })).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Remover Trote leve' }));
    expect(screen.queryByRole('listitem', { name: 'Trote leve' })).not.toBeInTheDocument();
  });

  it('asks for the title before sending anything', async () => {
    const user = userEvent.setup();
    const bodies = mockCreate();
    await openNew();

    await user.click(screen.getByRole('button', { name: 'Criar treino' }));

    expect(await screen.findByText('Informe o título do treino.')).toBeVisible();
    expect(screen.getByLabelText('Título')).toHaveAccessibleDescription(
      'Informe o título do treino.',
    );
    expect(bodies).toHaveLength(0);
  });

  it('creates a PDF training without blocks and says the PDF is sent after saving', async () => {
    const user = userEvent.setup();
    const bodies = mockCreate();
    mockTraining(training({ mode: 'pdf', blocks: [] }));
    await openNew();

    await user.type(screen.getByLabelText('Título'), 'Treino em PDF');
    await user.click(screen.getByRole('radio', { name: 'PDF' }));
    expect(screen.getByText('Salve o treino para enviar o PDF.')).toBeVisible();
    expect(
      screen.queryByRole('button', { name: 'Adicionar item em Aquecimento' }),
    ).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Criar treino' }));

    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0]).toMatchObject({ title: 'Treino em PDF', mode: 'pdf', blocks: [] });
  });

  it('keeps what was typed and explains a refusal for a missing coach role', async () => {
    const user = userEvent.setup();
    server.use(
      http.post('*/api/trainings', () =>
        HttpResponse.json(errorBody('coach_role_required', 'raw english text'), { status: 403 }),
      ),
    );
    await openNew();

    await user.type(screen.getByLabelText('Título'), 'Meu treino');
    await user.click(screen.getByRole('button', { name: 'Criar treino' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Só quem tem o papel de treinador(a) pode criar treinos.',
    );
    expect(screen.queryByText('raw english text')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Título')).toHaveValue('Meu treino');
  });

  it('shows a generic message when the save fails for any other reason', async () => {
    const user = userEvent.setup();
    server.use(
      http.post('*/api/trainings', () =>
        HttpResponse.json(errorBody('internal', 'boom'), { status: 500 }),
      ),
    );
    await openNew();

    await user.type(screen.getByLabelText('Título'), 'Meu treino');
    await user.click(screen.getByRole('button', { name: 'Criar treino' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Não foi possível salvar o treino. Tente novamente.',
    );
  });

  it('tells management without the coach role there is no access, with no form', async () => {
    mockSession(managementOnlyUser);
    renderRoutes('/treinos/novo');

    expect(await screen.findByText('Você não tem permissão para ver esta página.')).toBeVisible();
    expect(screen.queryByLabelText('Título')).not.toBeInTheDocument();
  });

  it('lets management who also coach create trainings', async () => {
    mockSession(managementCoachUser);
    mockLibrary();
    await openNew();

    expect(screen.getByRole('button', { name: 'Criar treino' })).toBeVisible();
  });
});
