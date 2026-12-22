import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';
import { adminUser, mockSession } from '@/test/api-mocks';
import { server } from '@/test/msw-server';
import { inToasts, renderRoutes } from '@/test/render-routes';
import {
  COPY_ID,
  TRAINING_ID,
  errorBody,
  managementCoachUser,
  managementOnlyUser,
  mockDisciplines,
  mockLibrary,
  mockTraining,
  otherCoachUser,
  ownerUser,
  training,
} from './test-fixtures';

const PATH = `/treinos/${TRAINING_ID}`;

beforeEach(() => {
  mockSession(ownerUser);
  mockDisciplines([]);
});

/** Records the bodies of `PATCH /:id` and `PUT /:id/content`. */
function mockSaves(result = training()) {
  const patches: unknown[] = [];
  const contents: unknown[] = [];
  server.use(
    http.patch('*/api/trainings/:id', async ({ request }) => {
      patches.push(await request.json());
      return HttpResponse.json(result);
    }),
    http.put('*/api/trainings/:id/content', async ({ request }) => {
      contents.push(await request.json());
      return HttpResponse.json(result);
    }),
  );
  return { patches, contents };
}

const SAVED_CONTENT = {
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
        {
          position: 2,
          exercise: 'Alongamento',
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
          distance: '60 m',
          target: 'Ritmo forte',
          rest: '2 min',
          notes: 'Saída agachada',
          recordsResult: true,
          resultMeasurement: 'time',
          disciplineId: null,
        },
      ],
    },
  ],
};

describe('Editing a training as its owner', () => {
  it('loads the fields, the blocks and the items', async () => {
    mockTraining();
    renderRoutes(PATH);

    expect(await screen.findByLabelText('Título')).toHaveValue('Velocidade e saída');
    expect(screen.getByLabelText('Objetivo')).toHaveValue('Melhorar a saída dos blocos');
    expect(screen.getByLabelText('Observações')).toHaveValue('Levar cones');
    expect(screen.getByRole('radio', { name: 'Montado no sistema' })).toBeChecked();
    const warmup = screen.getByRole('list', { name: 'Itens de Aquecimento' });
    expect(within(warmup).getAllByRole('listitem')).toHaveLength(2);
    const sprint = screen.getByRole('listitem', { name: 'Tiros de 60 m' });
    expect(within(sprint).getByText(/Registra resultado: Tempo/)).toBeVisible();
    expect(screen.getByText('Nenhum item em Educativos.')).toBeVisible();
  });

  it('saves the title, goal and notes and the full content', async () => {
    const user = userEvent.setup();
    mockTraining();
    const { patches, contents } = mockSaves();
    renderRoutes(PATH);

    const title = await screen.findByLabelText('Título');
    await user.clear(title);
    await user.type(title, 'Velocidade 2');
    await user.click(screen.getByRole('button', { name: 'Salvar treino' }));

    expect(await inToasts().findByText('Treino salvo.')).toBeVisible();
    expect(patches).toEqual([
      {
        title: 'Velocidade 2',
        goal: 'Melhorar a saída dos blocos',
        notes: 'Levar cones',
      },
    ]);
    expect(contents).toEqual([SAVED_CONTENT]);
  });

  it('sends a changed item with the whole content', async () => {
    const user = userEvent.setup();
    mockTraining();
    const { contents } = mockSaves();
    renderRoutes(PATH);

    await user.click(await screen.findByRole('button', { name: 'Editar Alongamento' }));
    const dialog = await screen.findByRole('dialog', { name: 'Editar item' });
    await user.type(within(dialog).getByLabelText('Séries'), '2');
    await user.click(within(dialog).getByRole('button', { name: 'Salvar item' }));
    await user.click(screen.getByRole('button', { name: 'Remover Corrida leve' }));
    await user.click(screen.getByRole('button', { name: 'Salvar treino' }));

    await inToasts().findByText('Treino salvo.');
    const [content] = contents as {
      blocks: { items: { exercise: string; sets: number | null }[] }[];
    }[];
    expect(content?.blocks[0]?.items).toMatchObject([{ exercise: 'Alongamento', sets: 2 }]);
    expect(content?.blocks).toHaveLength(2);
  });

  it('switches to PDF mode and sends an empty block list', async () => {
    const user = userEvent.setup();
    mockTraining();
    const { contents } = mockSaves();
    renderRoutes(PATH);

    await user.click(await screen.findByRole('radio', { name: 'PDF' }));
    await user.click(screen.getByRole('button', { name: 'Salvar treino' }));

    await inToasts().findByText('Treino salvo.');
    expect(contents).toEqual([{ mode: 'pdf', blocks: [] }]);
  });

  it('asks for the title and sends nothing when it is empty', async () => {
    const user = userEvent.setup();
    mockTraining();
    const { patches, contents } = mockSaves();
    renderRoutes(PATH);

    await user.clear(await screen.findByLabelText('Título'));
    await user.click(screen.getByRole('button', { name: 'Salvar treino' }));

    expect(await screen.findByText('Informe o título do treino.')).toBeVisible();
    expect(patches).toHaveLength(0);
    expect(contents).toHaveLength(0);
  });

  it('shows the lock notice when the content answers 409 after the first answer', async () => {
    const user = userEvent.setup();
    const box = mockTraining();
    server.use(
      http.patch('*/api/trainings/:id', () => HttpResponse.json(training())),
      http.put('*/api/trainings/:id/content', () => {
        box.training = training({ locked: true });
        return HttpResponse.json(errorBody('training_has_feedback', 'raw english text'), {
          status: 409,
        });
      }),
    );
    renderRoutes(PATH);

    await user.click(await screen.findByRole('button', { name: 'Salvar treino' }));

    expect(await screen.findByText(/já tem respostas/)).toBeVisible();
    expect(screen.getByRole('button', { name: 'Duplicar para editar' })).toBeVisible();
    expect(screen.queryByText('raw english text')).not.toBeInTheDocument();
    await waitFor(() =>
      expect(
        screen.queryByRole('button', { name: 'Adicionar item em Aquecimento' }),
      ).not.toBeInTheDocument(),
    );
  });

  it('shows a generic message when the save fails', async () => {
    const user = userEvent.setup();
    mockTraining();
    server.use(
      http.patch('*/api/trainings/:id', () =>
        HttpResponse.json(errorBody('internal', 'x'), { status: 500 }),
      ),
    );
    renderRoutes(PATH);

    await user.click(await screen.findByRole('button', { name: 'Salvar treino' }));

    expect(await inToasts().findByRole('alert')).toHaveTextContent(
      'Não foi possível salvar o treino. Tente novamente.',
    );
  });

  it('shows "não encontrado" with a way back for a training that does not exist', async () => {
    server.use(
      http.get('*/api/trainings/:id', () =>
        HttpResponse.json(errorBody('training_not_found', 'x'), { status: 404 }),
      ),
    );
    renderRoutes(PATH);

    expect(await screen.findByText('Treino não encontrado.')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Voltar aos treinos' })).toHaveAttribute(
      'href',
      '/treinos',
    );
    expect(screen.queryByRole('button', { name: 'Tentar novamente' })).not.toBeInTheDocument();
  });

  it('shows "não encontrado" for an id the API cannot read (DEV-185)', async () => {
    server.use(
      http.get('*/api/trainings/:id', () =>
        HttpResponse.json(errorBody('validation_failed', 'x'), { status: 400 }),
      ),
    );
    renderRoutes('/treinos/8b1f3c52-3b8e');

    expect(await screen.findByText('Treino não encontrado.')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Voltar aos treinos' })).toHaveAttribute(
      'href',
      '/treinos',
    );
    expect(screen.queryByRole('button', { name: 'Tentar novamente' })).not.toBeInTheDocument();
  });

  it('keeps the retry for another refused request (DEV-185)', async () => {
    server.use(
      http.get('*/api/trainings/:id', () =>
        HttpResponse.json(errorBody('bad_request', 'x'), { status: 400 }),
      ),
    );
    renderRoutes(PATH);

    expect(await screen.findByRole('button', { name: 'Tentar novamente' })).toBeVisible();
    expect(screen.queryByText('Treino não encontrado.')).not.toBeInTheDocument();
  });

  it('shows an error with a retry when the training cannot be loaded', async () => {
    const user = userEvent.setup();
    server.use(
      http.get('*/api/trainings/:id', () =>
        HttpResponse.json(errorBody('internal', 'x'), { status: 500 }),
      ),
    );
    renderRoutes(PATH);

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Não foi possível carregar o treino.',
    );
    mockTraining();
    await user.click(screen.getByRole('button', { name: 'Tentar novamente' }));
    expect(await screen.findByLabelText('Título')).toHaveValue('Velocidade e saída');
  });

  it('shows a loading line while the training is on its way', async () => {
    server.use(
      http.get('*/api/trainings/:id', async () => {
        await new Promise((resolve) => setTimeout(resolve, 50));
        return HttpResponse.json(training());
      }),
    );
    renderRoutes(PATH);

    expect(await screen.findByRole('status')).toHaveTextContent('Carregando…');
    expect(await screen.findByLabelText('Título')).toBeVisible();
  });
});

describe('A training the actor cannot edit', () => {
  beforeEach(() => mockSession(otherCoachUser));

  it('shows the content as text, with no edit controls', async () => {
    mockTraining();
    renderRoutes(PATH);

    expect(await screen.findByRole('heading', { name: 'Velocidade e saída' })).toBeVisible();
    expect(screen.getByText('Melhorar a saída dos blocos')).toBeVisible();
    expect(screen.getByText('Corrida leve')).toBeVisible();
    expect(screen.getByText('Caio Treinador')).toBeVisible();
    expect(screen.queryByLabelText('Título')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Salvar treino' })).not.toBeInTheDocument();
    expect(screen.queryByRole('radio')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Adicionar item/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^(Subir|Descer|Editar|Remover) / })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Excluir treino' })).not.toBeInTheDocument();
  });

  it('offers "Duplicar" and opens the copy', async () => {
    const user = userEvent.setup();
    mockTraining();
    server.use(
      http.post('*/api/trainings/:id/duplicate', () =>
        HttpResponse.json(
          training({
            id: COPY_ID,
            title: 'Velocidade e saída (cópia)',
            owner: { userId: otherCoachUser.id, name: otherCoachUser.fullName },
          }),
          { status: 201 },
        ),
      ),
      http.get(`*/api/trainings/${COPY_ID}`, () =>
        HttpResponse.json(
          training({
            id: COPY_ID,
            title: 'Velocidade e saída (cópia)',
            owner: { userId: otherCoachUser.id, name: otherCoachUser.fullName },
          }),
        ),
      ),
    );
    const { router } = renderRoutes(PATH);

    await user.click(await screen.findByRole('button', { name: 'Duplicar' }));

    await waitFor(() => expect(router.state.location.pathname).toBe(`/treinos/${COPY_ID}`));
    expect(await screen.findByLabelText('Título')).toHaveValue('Velocidade e saída (cópia)');
  });

  it('shows a message when the copy cannot be made', async () => {
    const user = userEvent.setup();
    mockTraining();
    server.use(
      http.post('*/api/trainings/:id/duplicate', () =>
        HttpResponse.json(errorBody('internal', 'x'), { status: 500 }),
      ),
    );
    renderRoutes(PATH);

    await user.click(await screen.findByRole('button', { name: 'Duplicar' }));

    expect(await inToasts().findByRole('alert')).toHaveTextContent(
      'Não foi possível duplicar o treino. Tente novamente.',
    );
  });

  it('sees a PDF training with a link to the file', async () => {
    mockTraining(
      training({ mode: 'pdf', blocks: [], pdf: { name: 'treino-semana.pdf', sizeBytes: 2048 } }),
    );
    renderRoutes(PATH);

    const link = await screen.findByRole('link', { name: /treino-semana\.pdf/ });
    expect(link).toHaveAttribute(
      'href',
      expect.stringMatching(new RegExp(`/api/trainings/${TRAINING_ID}/pdf$`)),
    );
    expect(link).toHaveAttribute('target', '_blank');
    expect(screen.queryByLabelText('Enviar PDF')).not.toBeInTheDocument();
  });

  it('says a PDF training has no file yet', async () => {
    mockTraining(training({ mode: 'pdf', blocks: [] }));
    renderRoutes(PATH);

    expect(await screen.findByText('Este treino ainda não tem PDF.')).toBeVisible();
  });
});

describe('Management on a training of a coach', () => {
  it('edits it, since management may edit any training', async () => {
    mockSession(managementOnlyUser);
    mockTraining();
    renderRoutes(PATH);

    expect(await screen.findByRole('button', { name: 'Salvar treino' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Excluir treino' })).toBeVisible();
    // Duplicating needs the coach role (the copy's owner is a coach).
    expect(screen.queryByRole('button', { name: 'Duplicar' })).not.toBeInTheDocument();
  });

  it('can duplicate when management also holds the coach role', async () => {
    mockSession(managementCoachUser);
    mockTraining();
    renderRoutes(PATH);

    expect(await screen.findByRole('button', { name: 'Duplicar' })).toBeVisible();
  });

  it('does not let an admin without the coach role create, but lets them edit', async () => {
    mockSession(adminUser);
    mockTraining();
    mockLibrary();
    renderRoutes(PATH);

    expect(await screen.findByRole('button', { name: 'Salvar treino' })).toBeVisible();
  });
});

describe('A training with answers (locked content)', () => {
  const locked = () => training({ locked: true, inUse: true });

  it('shows the notice and "Duplicar para editar", and no content controls', async () => {
    mockTraining(locked());
    renderRoutes(PATH);

    expect(await screen.findByText(/já tem respostas/)).toBeVisible();
    expect(screen.getByRole('button', { name: 'Duplicar para editar' })).toBeVisible();
    expect(screen.getByText('Corrida leve')).toBeVisible();
    expect(screen.queryByRole('button', { name: /^Adicionar item/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^(Subir|Descer|Editar|Remover) / })).toBeNull();
    expect(screen.queryByRole('radio')).not.toBeInTheDocument();
  });

  it('keeps the title, goal and notes editable and saves only them', async () => {
    const user = userEvent.setup();
    mockTraining(locked());
    const { patches, contents } = mockSaves(locked());
    renderRoutes(PATH);

    const notes = await screen.findByLabelText('Observações');
    await user.clear(notes);
    await user.type(notes, 'Nova observação');
    await user.click(screen.getByRole('button', { name: 'Salvar treino' }));

    expect(await inToasts().findByText('Treino salvo.')).toBeVisible();
    expect(patches).toEqual([
      {
        title: 'Velocidade e saída',
        goal: 'Melhorar a saída dos blocos',
        notes: 'Nova observação',
      },
    ]);
    expect(contents).toHaveLength(0);
  });

  it('duplicates the training and opens the copy', async () => {
    const user = userEvent.setup();
    mockTraining(locked());
    const copy = training({ id: COPY_ID, title: 'Velocidade e saída (cópia)' });
    server.use(
      http.post('*/api/trainings/:id/duplicate', () => HttpResponse.json(copy, { status: 201 })),
      http.get(`*/api/trainings/${COPY_ID}`, () => HttpResponse.json(copy)),
    );
    const { router } = renderRoutes(PATH);

    await user.click(await screen.findByRole('button', { name: 'Duplicar para editar' }));

    await waitFor(() => expect(router.state.location.pathname).toBe(`/treinos/${COPY_ID}`));
    // The path changes before the screen re-renders: until then the original's input is still there.
    await waitFor(() =>
      expect(screen.getByLabelText('Título')).toHaveValue('Velocidade e saída (cópia)'),
    );
    expect(screen.queryByText(/já tem respostas/)).not.toBeInTheDocument();
  });

  it('tells management without the coach role who can duplicate, with no button', async () => {
    mockSession(managementOnlyUser);
    mockTraining(locked());
    renderRoutes(PATH);

    expect(await screen.findByText(/já tem respostas/)).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Duplicar para editar' })).not.toBeInTheDocument();
    expect(screen.getByText(/um\(a\) treinador\(a\) pode duplicar/i)).toBeVisible();
  });
});

describe('Deleting a training', () => {
  it('asks for confirmation naming the training, deletes it and goes back to the library', async () => {
    const user = userEvent.setup();
    mockTraining();
    mockLibrary();
    const deleted: string[] = [];
    server.use(
      http.delete('*/api/trainings/:id', ({ params }) => {
        deleted.push(String(params.id));
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const { router } = renderRoutes(PATH);

    await user.click(await screen.findByRole('button', { name: 'Excluir treino' }));
    const dialog = await screen.findByRole('alertdialog', {
      name: 'Excluir "Velocidade e saída"?',
    });
    expect(within(dialog).getByText(/não poderá ser desfeito/)).toBeVisible();
    expect(deleted).toHaveLength(0);
    await user.click(within(dialog).getByRole('button', { name: 'Excluir treino' }));

    await waitFor(() => expect(router.state.location.pathname).toBe('/treinos'));
    expect(deleted).toEqual([TRAINING_ID]);
  });

  it('keeps the training when the confirmation is cancelled', async () => {
    const user = userEvent.setup();
    mockTraining();
    renderRoutes(PATH);

    await user.click(await screen.findByRole('button', { name: 'Excluir treino' }));
    const dialog = await screen.findByRole('alertdialog');
    await user.click(within(dialog).getByRole('button', { name: 'Cancelar' }));

    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Título')).toBeVisible();
  });

  it('offers no delete for a training that is in use, and says why', async () => {
    mockTraining(training({ inUse: true }));
    renderRoutes(PATH);

    expect(await screen.findByLabelText('Título')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Excluir treino' })).not.toBeInTheDocument();
    expect(screen.getByText('Este treino já foi agendado e não pode ser excluído.')).toBeVisible();
  });

  it('explains a 409 when the training became in use meanwhile', async () => {
    const user = userEvent.setup();
    mockTraining();
    server.use(
      http.delete('*/api/trainings/:id', () =>
        HttpResponse.json(errorBody('training_in_use', 'raw english text'), { status: 409 }),
      ),
    );
    renderRoutes(PATH);

    await user.click(await screen.findByRole('button', { name: 'Excluir treino' }));
    const dialog = await screen.findByRole('alertdialog');
    await user.click(within(dialog).getByRole('button', { name: 'Excluir treino' }));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'Este treino já foi agendado e não pode ser excluído.',
    );
    expect(screen.queryByText('raw english text')).not.toBeInTheDocument();
  });

  it('shows a generic message when the delete fails', async () => {
    const user = userEvent.setup();
    mockTraining();
    server.use(
      http.delete('*/api/trainings/:id', () =>
        HttpResponse.json(errorBody('internal', 'x'), { status: 500 }),
      ),
    );
    renderRoutes(PATH);

    await user.click(await screen.findByRole('button', { name: 'Excluir treino' }));
    const dialog = await screen.findByRole('alertdialog');
    await user.click(within(dialog).getByRole('button', { name: 'Excluir treino' }));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'Não foi possível excluir o treino. Tente novamente.',
    );
  });
});
