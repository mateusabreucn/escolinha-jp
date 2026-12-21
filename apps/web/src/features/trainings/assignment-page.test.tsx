import type { AssignmentDetail, CurrentUser } from '@escolinha/api-client';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { athleteOnlyUser, mockGroupList, mockPicker, sub14 } from '@/features/groups/test-fixtures';
import { mockSession } from '@/test/api-mocks';
import { server } from '@/test/msw-server';
import { inToasts, renderRoutes } from '@/test/render-routes';
import {
  ASSIGNMENT_ID,
  GYM,
  NEW_ASSIGNMENT_ID,
  TRACK,
  anaTarget,
  assignment,
  deferred,
  detail,
  mockAssignment,
  mockLocations,
  mockTrainingAssignments,
  mockWeek,
  mockWrite,
  reachedAna,
  reachedBruno,
  sub14Target,
  useFixedWeek,
} from './assignment-fixtures';
import {
  COPY_ID,
  TRAINING_ID,
  errorBody,
  managementOnlyUser,
  mockTraining,
  ownerUser,
  training,
} from './test-fixtures';
import { loaded, pick } from '@/test/select';

useFixedWeek();
afterEach(() => {
  vi.restoreAllMocks();
});

const CONSOLE_METHODS = ['debug', 'error', 'info', 'log', 'warn'] as const;

/** Everything written to the console from now on, as one string. */
function recordConsole() {
  const spies = CONSOLE_METHODS.map((method) => vi.spyOn(console, method));
  return () => JSON.stringify(spies.flatMap((spy) => spy.mock.calls));
}

const PATH = `/atribuicoes/${ASSIGNMENT_ID}`;
const API = `/assignments/${ASSIGNMENT_ID}`;
const HAS_FEEDBACK = 'Esta atribuição já tem respostas de atletas e não pode mais ser alterada.';

function openAssignment(initial: AssignmentDetail = detail(), actor: CurrentUser = ownerUser) {
  mockSession(actor);
  const box = mockAssignment(initial);
  const rendered = renderRoutes(PATH);
  return { ...rendered, box, user: userEvent.setup() };
}

const athletes = () => screen.findByRole('list', { name: 'Atletas do treino' });

async function athleteRow(name: string) {
  return within(await athletes()).getByRole('listitem', { name });
}

describe('a scheduled training', () => {
  it('shows the training, the target, when and where', async () => {
    openAssignment();

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Velocidade e saída' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Sub-14 manhã')).toBeInTheDocument();
    expect(screen.getByText('quarta-feira, 02/12/2026')).toBeInTheDocument();
    expect(screen.getByText('19:00 às 20:30')).toBeInTheDocument();
    expect(screen.getByText(TRACK.name)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ver o treino' })).toHaveAttribute(
      'href',
      `/treinos/${TRAINING_ID}`,
    );
  });

  it('lists the reached athletes with their answer status', async () => {
    openAssignment();

    const ana = await athleteRow('Ana Lima');
    expect(within(ana).getByText('Sem resposta')).toBeInTheDocument();
    const bruno = await athleteRow('Bruno Souza');
    expect(within(bruno).getByText('Respondeu')).toBeInTheDocument();
    expect(within(bruno).getByText('Afastado')).toBeInTheDocument();
    expect(screen.getByText('1/2 respostas')).toBeInTheDocument();
  });

  it('offers neither exclusion nor copy for an athlete who already answered', async () => {
    openAssignment();

    const bruno = await athleteRow('Bruno Souza');
    expect(within(bruno).queryByRole('button')).not.toBeInTheDocument();
  });

  it('says when nobody is reached', async () => {
    openAssignment(detail({ reached: [] }));

    expect(await screen.findByText('Nenhum atleta recebe este treino.')).toBeInTheDocument();
  });

  it('shows no access to an athlete without asking the API', async () => {
    mockSession(athleteOnlyUser);

    renderRoutes(PATH);

    expect(
      await screen.findByText('Você não tem permissão para ver esta página.'),
    ).toBeInTheDocument();
  });

  it('says a missing assignment was not found', async () => {
    mockSession(ownerUser);
    mockAssignment();

    renderRoutes('/atribuicoes/00000000-0000-4000-8000-000000000999');

    expect(await screen.findByText('Treino agendado não encontrado.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Voltar à semana' })).toHaveAttribute(
      'href',
      '/semana',
    );
  });

  it('shows loading, then an error with a retry', async () => {
    mockSession(ownerUser);
    let fail = true;
    server.use(
      http.get('*/api/assignments/:id', () =>
        fail
          ? HttpResponse.json(errorBody('internal', 'boom'), { status: 500 })
          : HttpResponse.json(detail()),
      ),
    );
    renderRoutes(PATH);
    const user = userEvent.setup();

    expect(await screen.findByText('Carregando…')).toBeInTheDocument();
    expect(
      await screen.findByText('Não foi possível carregar o treino agendado.'),
    ).toBeInTheDocument();
    fail = false;
    await user.click(screen.getByRole('button', { name: 'Tentar novamente' }));

    expect(await athletes()).toBeInTheDocument();
  });
});

describe('exclusions', () => {
  it('excludes with a reason and moves the athlete to "Excluídos"', async () => {
    const written = recordConsole();
    const { box, user } = openAssignment();
    const writes = mockWrite('post', `${API}/exclusions`, {
      status: 204,
      onSuccess: () => {
        box.detail = detail({
          reached: [reachedBruno],
          exclusions: [
            {
              athleteId: 'athlete-ana',
              fullName: 'Ana Lima',
              reason: 'Dor no joelho',
              personalized: null,
            },
          ],
        });
      },
    });

    await user.click(
      within(await athleteRow('Ana Lima')).getByRole('button', { name: 'Excluir do treino' }),
    );
    const dialog = await screen.findByRole('dialog', { name: 'Excluir Ana Lima deste treino?' });
    await user.type(within(dialog).getByLabelText('Motivo (opcional)'), 'Dor no joelho');
    await user.click(within(dialog).getByRole('button', { name: 'Excluir do treino' }));

    await waitFor(() => expect(writes).toHaveLength(1));
    expect(writes[0]?.body).toEqual({ athleteId: 'athlete-ana', reason: 'Dor no joelho' });
    const excluded = await screen.findByRole('list', { name: 'Excluídos' });
    const row = within(excluded).getByRole('listitem', { name: 'Ana Lima' });
    expect(within(row).getByText('Motivo: Dor no joelho')).toBeInTheDocument();
    await waitFor(async () =>
      expect(
        within(await athletes()).queryByRole('listitem', { name: 'Ana Lima' }),
      ).not.toBeInTheDocument(),
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    // The reason may hold health details: that row is the only place it appears.
    expect(screen.getAllByText(/Dor no joelho/)).toHaveLength(1);
    expect(written()).not.toContain('Dor no joelho');
  });

  it('refreshes the athletes even when the dialog is cancelled while sending', async () => {
    const { box, user } = openAssignment();
    const answer = deferred();
    const writes = mockWrite('post', `${API}/exclusions`, {
      status: 204,
      hold: answer.promise,
      onSuccess: () => {
        box.detail = detail({
          reached: [reachedBruno],
          exclusions: [
            { athleteId: 'athlete-ana', fullName: 'Ana Lima', reason: null, personalized: null },
          ],
        });
      },
    });

    await user.click(
      within(await athleteRow('Ana Lima')).getByRole('button', { name: 'Excluir do treino' }),
    );
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Excluir do treino' }));
    await waitFor(() => expect(writes).toHaveLength(1));
    await user.click(within(dialog).getByRole('button', { name: 'Cancelar' }));
    answer.release();

    const excluded = await screen.findByRole('list', { name: 'Excluídos' });
    expect(within(excluded).getByRole('listitem', { name: 'Ana Lima' })).toBeInTheDocument();
  });

  it.each([
    ['the group coach', ownerUser],
    ['management', managementOnlyUser],
  ])('shows %s each reason in its row, and nothing without one', async (_, actor) => {
    openAssignment(
      detail({
        reached: [],
        exclusions: [
          {
            athleteId: 'athlete-ana',
            fullName: 'Ana Lima',
            reason: 'Dor no joelho',
            personalized: null,
          },
          { athleteId: 'athlete-caio', fullName: 'Caio Reis', reason: null, personalized: null },
          {
            athleteId: 'athlete-duda',
            fullName: 'Duda Melo',
            reason: 'customized',
            personalized: null,
          },
        ],
      }),
      actor,
    );

    const excluded = await screen.findByRole('list', { name: 'Excluídos' });
    const row = (name: string) => within(excluded).getByRole('listitem', { name });
    expect(within(row('Ana Lima')).getByText('Motivo: Dor no joelho')).toBeInTheDocument();
    expect(row('Caio Reis')).toHaveTextContent(/^Caio ReisRestaurar$/);
    expect(row('Duda Melo')).toHaveTextContent(/^Duda MeloTreino personalizadoRestaurar$/);
  });

  it('leaves the reason out when it is empty', async () => {
    const { user } = openAssignment();
    const writes = mockWrite('post', `${API}/exclusions`, { status: 204 });

    await user.click(
      within(await athleteRow('Ana Lima')).getByRole('button', { name: 'Excluir do treino' }),
    );
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Excluir do treino' }));

    await waitFor(() => expect(writes).toHaveLength(1));
    expect(writes[0]?.body).toEqual({ athleteId: 'athlete-ana' });
  });

  it('shows the API message when the athlete answered in the meantime', async () => {
    const { user } = openAssignment();
    mockWrite('post', `${API}/exclusions`, {
      status: 409,
      code: 'assignment_has_feedback',
      message: HAS_FEEDBACK,
    });

    await user.click(
      within(await athleteRow('Ana Lima')).getByRole('button', { name: 'Excluir do treino' }),
    );
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Excluir do treino' }));

    expect(await within(dialog).findByText(HAS_FEEDBACK)).toBeInTheDocument();
  });

  it('restores an excluded athlete', async () => {
    const { box, user } = openAssignment(
      detail({
        reached: [reachedBruno],
        exclusions: [
          {
            athleteId: 'athlete-ana',
            fullName: 'Ana Lima',
            reason: 'customized',
            personalized: null,
          },
        ],
      }),
    );
    const writes = mockWrite('delete', `${API}/exclusions/athlete-ana`, {
      status: 204,
      onSuccess: () => {
        box.detail = detail();
      },
    });

    const excluded = await screen.findByRole('list', { name: 'Excluídos' });
    const row = within(excluded).getByRole('listitem', { name: 'Ana Lima' });
    expect(within(row).getByText('Treino personalizado')).toBeInTheDocument();
    expect(within(row).queryByText('customized')).not.toBeInTheDocument();
    await user.click(within(row).getByRole('button', { name: 'Restaurar' }));

    await waitFor(() => expect(writes).toHaveLength(1));
    expect(await screen.findByText('Ninguém foi excluído.')).toBeInTheDocument();
    expect(await athleteRow('Ana Lima')).toBeInTheDocument();
  });

  it('shows a refused restore in Portuguese, without repeating the reason', async () => {
    const written = recordConsole();
    const { user } = openAssignment(
      detail({
        exclusions: [
          {
            athleteId: 'athlete-caio',
            fullName: 'Caio Reis',
            reason: 'Crise de asma',
            personalized: null,
          },
        ],
      }),
    );
    mockWrite('delete', `${API}/exclusions/athlete-caio`, {
      status: 403,
      code: 'forbidden',
      message: 'Forbidden',
    });

    await user.click(await screen.findByRole('button', { name: 'Restaurar' }));

    expect(await screen.findByText('Você não tem permissão para fazer isto.')).toBeInTheDocument();
    expect(screen.getAllByText(/Crise de asma/)).toHaveLength(1);
    expect(written()).not.toContain('Crise de asma');
  });
});

describe('customizing for one athlete', () => {
  async function confirmCustomize(user: ReturnType<typeof userEvent.setup>) {
    await user.click(
      within(await athleteRow('Ana Lima')).getByRole('button', {
        name: 'Personalizar para este atleta',
      }),
    );
    const dialog = await screen.findByRole('dialog', {
      name: 'Personalizar o treino para Ana Lima?',
    });
    await user.click(within(dialog).getByRole('button', { name: 'Personalizar' }));
    return dialog;
  }

  it('creates the copy and opens it', async () => {
    const { router, user } = openAssignment();
    mockTraining(training({ id: COPY_ID, title: 'Velocidade e saída (cópia)' }));
    mockTrainingAssignments([]);
    const writes = mockWrite('post', `${API}/customize`, {
      status: 201,
      body: { trainingId: COPY_ID, assignmentId: NEW_ASSIGNMENT_ID },
    });

    await confirmCustomize(user);

    await waitFor(() => expect(router.state.location.pathname).toBe(`/treinos/${COPY_ID}`));
    expect(writes[0]?.body).toEqual({ athleteId: 'athlete-ana' });
    expect(await screen.findByDisplayValue('Velocidade e saída (cópia)')).toBeInTheDocument();
  });

  it.each([
    [409, 'athlete_not_reached', 'Este treino não chega a este atleta.'],
    [409, 'assignment_has_feedback', HAS_FEEDBACK],
    [
      403,
      'coach_role_required',
      'Só quem tem o papel de treinador(a) personaliza treinos, pois a cópia precisa de um treinador responsável.',
    ],
  ])('shows the message of a %i %s and stays on the screen', async (status, code, message) => {
    const { router, user } = openAssignment();
    mockWrite('post', `${API}/customize`, { status, code, message });

    const dialog = await confirmCustomize(user);

    expect(await within(dialog).findByText(message)).toBeInTheDocument();
    expect(router.state.location.pathname).toBe(PATH);
  });

  it('is hidden from management without the coach role, who may still exclude', async () => {
    openAssignment(detail(), managementOnlyUser);

    const ana = await athleteRow('Ana Lima');
    expect(within(ana).getByRole('button', { name: 'Excluir do treino' })).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Personalizar para este atleta' }),
    ).not.toBeInTheDocument();
  });

  it('offers neither exclusion nor copy on an individual training', async () => {
    openAssignment(detail({ target: anaTarget, reached: [reachedAna] }));

    const ana = await athleteRow('Ana Lima');
    expect(within(ana).queryByRole('button')).not.toBeInTheDocument();
    expect(screen.queryByText('Excluídos')).not.toBeInTheDocument();
  });
});

describe('assigning again', () => {
  function openAgain(initial: AssignmentDetail) {
    const opened = openAssignment(initial);
    mockGroupList([sub14]);
    mockLocations();
    return opened;
  }

  it('pre-fills the same group, time and place one week later', async () => {
    const { router, user } = openAgain(detail());
    const writes = mockWrite('post', `/trainings/${TRAINING_ID}/assignments`, {
      status: 201,
      body: assignment({ id: NEW_ASSIGNMENT_ID, date: '2026-12-09' }),
    });

    await user.click(await screen.findByRole('button', { name: 'Atribuir de novo' }));
    const dialog = await screen.findByRole('dialog', { name: 'Atribuir de novo' });

    expect(within(dialog).getByLabelText('Data')).toHaveValue('09/12/2026');
    expect(within(dialog).getByLabelText('Início (opcional)')).toHaveValue('19:00');
    expect(within(dialog).getByLabelText('Término (opcional)')).toHaveValue('20:30');
    await waitFor(() =>
      expect(within(dialog).getByRole('combobox', { name: 'Grupo' })).toHaveValue(sub14.id),
    );
    await waitFor(() =>
      expect(within(dialog).getByRole('combobox', { name: 'Local (opcional)' })).toHaveValue(
        TRACK.id,
      ),
    );
    await user.click(within(dialog).getByRole('button', { name: 'Atribuir' }));

    await waitFor(() => expect(writes).toHaveLength(1));
    expect(writes[0]?.body).toEqual({
      groupId: sub14.id,
      date: '2026-12-09',
      startTime: '19:00',
      endTime: '20:30',
      locationId: TRACK.id,
    });
    await waitFor(() =>
      expect(router.state.location.pathname).toBe(`/atribuicoes/${NEW_ASSIGNMENT_ID}`),
    );
  });

  it('refreshes the screen, without leaving it, when cancelled while sending', async () => {
    const { box, router, user } = openAgain(detail());
    const answer = deferred();
    const writes = mockWrite('post', `/trainings/${TRAINING_ID}/assignments`, {
      status: 201,
      body: assignment({ id: NEW_ASSIGNMENT_ID, date: '2026-12-09' }),
      hold: answer.promise,
      onSuccess: () => {
        box.detail = detail({ location: GYM });
      },
    });

    await user.click(await screen.findByRole('button', { name: 'Atribuir de novo' }));
    const dialog = await screen.findByRole('dialog', { name: 'Atribuir de novo' });
    await loaded(user, within(dialog).getByRole('combobox', { name: 'Grupo' }), sub14.name);
    await loaded(
      user,
      within(dialog).getByRole('combobox', { name: 'Local (opcional)' }),
      GYM.name,
    );
    await user.click(within(dialog).getByRole('button', { name: 'Atribuir' }));
    await waitFor(() => expect(writes).toHaveLength(1));
    await user.click(within(dialog).getByRole('button', { name: 'Cancelar' }));
    answer.release();

    expect(await screen.findByText(GYM.name)).toBeInTheDocument();
    expect(router.state.location.pathname).toBe(PATH);
  });

  it('pre-fills the athlete and leaves out a place that is no longer active', async () => {
    const { user } = openAgain(
      detail({
        target: anaTarget,
        reached: [reachedAna],
        location: { id: 'location-old', name: 'Quadra antiga' },
        startTime: null,
        endTime: null,
        date: '2026-12-28',
      }),
    );
    mockPicker([]);
    const writes = mockWrite('post', `/trainings/${TRAINING_ID}/assignments`, {
      status: 201,
      body: assignment({ id: NEW_ASSIGNMENT_ID }),
    });

    await user.click(await screen.findByRole('button', { name: 'Atribuir de novo' }));
    const dialog = await screen.findByRole('dialog', { name: 'Atribuir de novo' });

    expect(within(dialog).getByRole('radio', { name: 'Um atleta' })).toBeChecked();
    expect(within(dialog).getByText('Selecionado: Ana Lima')).toBeInTheDocument();
    expect(within(dialog).getByLabelText('Data')).toHaveValue('04/01/2027');
    await loaded(
      user,
      within(dialog).getByRole('combobox', { name: 'Local (opcional)' }),
      GYM.name,
    );
    expect(
      within(dialog).getByText('O local anterior está desativado. Escolha outro, se quiser.'),
    ).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Atribuir' }));

    await waitFor(() => expect(writes).toHaveLength(1));
    expect(writes[0]?.body).toEqual({ athleteId: 'athlete-ana', date: '2027-01-04' });
  });
});

/** Nobody answered yet: "Editar" and "Excluir treino agendado" are offered. */
const unanswered = (overrides: Partial<AssignmentDetail> = {}) =>
  detail({ reached: [reachedAna], ...overrides });

describe('editing and deleting', () => {
  it('changes date, time and place, clearing what was emptied', async () => {
    const { box, user } = openAssignment(unanswered());
    mockLocations();
    const writes = mockWrite('patch', API, {
      status: 200,
      body: assignment(),
      onSuccess: () => {
        box.detail = unanswered({ date: '2026-12-05', startTime: null, location: GYM });
      },
    });

    await user.click(await screen.findByRole('button', { name: 'Editar' }));
    const dialog = await screen.findByRole('dialog', { name: 'Editar treino agendado' });
    await user.clear(within(dialog).getByLabelText('Data'));
    await user.type(within(dialog).getByLabelText('Data'), '05122026');
    await user.clear(within(dialog).getByLabelText('Início (opcional)'));
    await loaded(
      user,
      within(dialog).getByRole('combobox', { name: 'Local (opcional)' }),
      GYM.name,
    );
    await pick(user, within(dialog).getByRole('combobox', { name: 'Local (opcional)' }), GYM.id);
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));

    await waitFor(() => expect(writes).toHaveLength(1));
    expect(writes[0]?.body).toEqual({
      date: '2026-12-05',
      startTime: null,
      endTime: '20:30',
      locationId: GYM.id,
    });
    expect(await screen.findByText('sábado, 05/12/2026')).toBeInTheDocument();
  });

  it('refreshes the screen even when the edit is cancelled while saving', async () => {
    const { box, user } = openAssignment(unanswered());
    mockLocations();
    const answer = deferred();
    const writes = mockWrite('patch', API, {
      status: 200,
      body: assignment(),
      hold: answer.promise,
      onSuccess: () => {
        box.detail = unanswered({ date: '2026-12-05' });
      },
    });

    await user.click(await screen.findByRole('button', { name: 'Editar' }));
    const dialog = await screen.findByRole('dialog', { name: 'Editar treino agendado' });
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(writes).toHaveLength(1));
    await user.click(within(dialog).getByRole('button', { name: 'Cancelar' }));
    answer.release();

    expect(await screen.findByText('sábado, 05/12/2026')).toBeInTheDocument();
  });

  it('keeps a place that is no longer active when it is not changed', async () => {
    const old = { id: 'location-old', name: 'Quadra antiga' };
    const { user } = openAssignment(unanswered({ location: old }));
    mockLocations();
    const writes = mockWrite('patch', API, { status: 200, body: assignment() });

    await user.click(await screen.findByRole('button', { name: 'Editar' }));
    const dialog = await screen.findByRole('dialog');
    await loaded(
      user,
      within(dialog).getByRole('combobox', { name: 'Local (opcional)' }),
      GYM.name,
    );
    expect(within(dialog).getByRole('combobox', { name: 'Local (opcional)' })).toHaveValue(old.id);
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));

    await waitFor(() => expect(writes).toHaveLength(1));
    expect(writes[0]?.body).toEqual({ date: '2026-12-02', startTime: '19:00', endTime: '20:30' });
  });

  it('shows the API message when an answer arrived before the edit was saved', async () => {
    const { user } = openAssignment(unanswered());
    mockLocations();
    mockWrite('patch', API, {
      status: 409,
      code: 'assignment_has_feedback',
      message: HAS_FEEDBACK,
    });

    await user.click(await screen.findByRole('button', { name: 'Editar' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));

    expect(await within(dialog).findByText(HAS_FEEDBACK)).toBeInTheDocument();
  });

  it('deletes after a confirmation and returns to the week of that date', async () => {
    const { router, user } = openAssignment(unanswered({ date: '2026-12-09' }));
    mockWeek();
    const writes = mockWrite('delete', API, { status: 204 });

    await user.click(await screen.findByRole('button', { name: 'Excluir treino agendado' }));
    const dialog = await screen.findByRole('alertdialog', {
      name: 'Excluir este treino agendado?',
    });
    expect(writes).toHaveLength(0);
    await user.click(within(dialog).getByRole('button', { name: 'Excluir' }));

    await waitFor(() => expect(router.state.location.pathname).toBe('/semana'));
    expect(router.state.location.search).toBe('?week=2026-W50');
    expect(writes).toHaveLength(1);
  });

  it('shows the API message when an answer arrived before the delete', async () => {
    const { router, user } = openAssignment(unanswered());
    mockWrite('delete', API, {
      status: 409,
      code: 'assignment_has_feedback',
      message: HAS_FEEDBACK,
    });

    await user.click(await screen.findByRole('button', { name: 'Excluir treino agendado' }));
    const dialog = await screen.findByRole('alertdialog');
    await user.click(within(dialog).getByRole('button', { name: 'Excluir' }));

    expect(await within(dialog).findByText(HAS_FEEDBACK)).toBeInTheDocument();
    expect(router.state.location.pathname).toBe(PATH);
  });
});

describe('a scheduled training with answers (DEV-182)', () => {
  const NOTE = 'Este treino agendado já tem respostas, por isso não pode ser editado nem excluído.';
  const edit = () => screen.queryByRole('button', { name: 'Editar' });
  const remove = () => screen.queryByRole('button', { name: 'Excluir treino agendado' });

  it('replaces "Editar" and "Excluir treino agendado" with a note saying why', async () => {
    openAssignment(detail({ hasFeedback: true }));
    await athletes();

    expect(screen.getByText(NOTE)).toBeVisible();
    expect(edit()).not.toBeInTheDocument();
    expect(remove()).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Atribuir de novo' })).toBeVisible();
  });

  it('trusts "hasFeedback" when the one who answered is no longer reached', async () => {
    openAssignment(detail({ reached: [reachedAna], hasFeedback: true }));
    await athletes();

    expect(screen.getByText(NOTE)).toBeVisible();
    expect(edit()).not.toBeInTheDocument();
    expect(remove()).not.toBeInTheDocument();
  });

  it('keeps both buttons and shows no note while nobody answered', async () => {
    openAssignment(detail({ reached: [reachedAna] }));
    await athletes();

    expect(edit()).toBeVisible();
    expect(remove()).toBeVisible();
    expect(screen.queryByText(NOTE)).not.toBeInTheDocument();
  });
});

describe('restoring a personalized athlete (DEV-182)', () => {
  it('shows the API message', async () => {
    const message =
      'Este atleta tem um treino personalizado neste dia. Exclua o treino personalizado antes de devolvê-lo ao treino do grupo.';
    const { user } = openAssignment(
      detail({
        exclusions: [
          {
            athleteId: 'athlete-duda',
            fullName: 'Duda Melo',
            reason: 'customized',
            personalized: null,
          },
        ],
      }),
    );
    mockWrite('delete', `${API}/exclusions/athlete-duda`, {
      status: 409,
      code: 'customized_training_exists',
      message,
    });

    await user.click(await screen.findByRole('button', { name: 'Restaurar' }));

    expect(await inToasts().findByRole('alert')).toHaveTextContent(message);
  });
});

describe('"Atribuir de novo" and the state of the group (DEV-182)', () => {
  const again = () => screen.queryByRole('button', { name: 'Atribuir de novo' });
  const inactive = { ...sub14Target, group: { ...sub14Target.group, active: false } };

  it('is hidden for a deactivated group', async () => {
    openAssignment(detail({ target: inactive }));
    await athletes();

    expect(again()).not.toBeInTheDocument();
  });

  it('is offered for an active group', async () => {
    openAssignment(detail());
    await athletes();

    expect(again()).toBeVisible();
  });

  it('is offered for an individual training', async () => {
    openAssignment(detail({ target: anaTarget, reached: [reachedAna] }));
    await athletes();

    expect(again()).toBeVisible();
  });
});

describe('"Grupo" in the personalize dialog (DEV-182)', () => {
  it('says the athlete stops receiving the group training', async () => {
    const { user } = openAssignment();

    await user.click(
      within(await athleteRow('Ana Lima')).getByRole('button', {
        name: 'Personalizar para este atleta',
      }),
    );

    expect(await screen.findByRole('dialog')).toHaveTextContent(
      'deixa de receber o treino do grupo',
    );
  });
});
