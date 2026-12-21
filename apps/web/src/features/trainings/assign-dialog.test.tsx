import type { CurrentUser } from '@escolinha/api-client';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import {
  mockGroupList,
  mockPicker,
  pickerItem,
  sub14,
  sub16,
} from '@/features/groups/test-fixtures';
import { mockSession } from '@/test/api-mocks';
import { server } from '@/test/msw-server';
import { inToasts, renderRoutes } from '@/test/render-routes';
import {
  ASSIGNMENT_ID,
  GYM,
  TODAY,
  TRACK,
  anaTarget,
  assignment,
  deferred,
  locations,
  mockLocations,
  mockTrainingAssignments,
  mockWrite,
  useFixedWeek,
} from './assignment-fixtures';
import {
  TRAINING_ID,
  errorBody,
  managementOnlyUser,
  mockTraining,
  ownerUser,
  training,
} from './test-fixtures';
import { inList, pick } from '@/test/select';

useFixedWeek();

const ASSIGN_PATH = `/trainings/${TRAINING_ID}/assignments`;

function openTraining(user: CurrentUser = ownerUser) {
  mockSession(user);
  mockTraining(training());
  const scheduled = mockTrainingAssignments([]);
  const groups = mockGroupList(user === ownerUser ? [sub14] : [sub14, sub16]);
  const places = mockLocations();
  const rendered = renderRoutes(`/treinos/${TRAINING_ID}`);
  return { ...rendered, scheduled, groups, places };
}

async function openDialog() {
  const user = userEvent.setup();
  await user.click(await screen.findByRole('button', { name: 'Atribuir' }));
  const dialog = await screen.findByRole('dialog', { name: 'Atribuir treino' });
  return { user, dialog, within: within(dialog) };
}

describe('the scheduled list of a training', () => {
  it('says when the training was never scheduled', async () => {
    openTraining();

    const section = await screen.findByRole('region', { name: 'Treinos agendados' });

    expect(
      await within(section).findByText('Este treino ainda não foi agendado.'),
    ).toBeInTheDocument();
  });

  it('links each scheduled date to its screen, with the target', async () => {
    mockSession(ownerUser);
    mockTraining(training());
    mockTrainingAssignments([assignment(), assignment({ id: 'other', target: anaTarget })]);

    renderRoutes(`/treinos/${TRAINING_ID}`);

    const list = await screen.findByRole('list', { name: 'Treinos agendados' });
    const links = within(list).getAllByRole('link');
    expect(links[0]).toHaveAttribute('href', `/atribuicoes/${ASSIGNMENT_ID}`);
    expect(links[0]).toHaveTextContent('02/12/2026');
    expect(links[0]).toHaveTextContent('Sub-14 manhã');
    expect(links[1]).toHaveTextContent('Ana Lima');
  });

  it('offers a retry when the list fails', async () => {
    mockSession(ownerUser);
    mockTraining(training());
    let fail = true;
    server.use(
      http.get('*/api/trainings/:id/assignments', () =>
        fail
          ? HttpResponse.json(errorBody('internal', 'boom'), { status: 500 })
          : HttpResponse.json([]),
      ),
    );
    renderRoutes(`/treinos/${TRAINING_ID}`);
    const user = userEvent.setup();

    expect(
      await screen.findByText('Não foi possível carregar os treinos agendados.'),
    ).toBeInTheDocument();
    fail = false;
    await user.click(screen.getByRole('button', { name: 'Tentar novamente' }));

    expect(await screen.findByText('Este treino ainda não foi agendado.')).toBeInTheDocument();
  });
});

describe('assigning a training', () => {
  it('sends the group, date, times and location, and lists the new date', async () => {
    const { scheduled } = openTraining();
    const created = assignment({ location: GYM });
    const writes = mockWrite('post', ASSIGN_PATH, {
      status: 201,
      body: created,
      onSuccess: () => {
        scheduled.assignments = [created];
      },
    });
    const { user, within: dialog } = await openDialog();

    await pick(user, await dialog.findByRole('combobox', { name: 'Grupo' }), sub14.id);
    await user.type(dialog.getByLabelText('Início (opcional)'), '19:00');
    await user.type(dialog.getByLabelText('Término (opcional)'), '20:30');
    await pick(user, dialog.getByRole('combobox', { name: 'Local (opcional)' }), GYM.id);
    await user.click(dialog.getByRole('button', { name: 'Atribuir' }));

    await waitFor(() => expect(writes).toHaveLength(1));
    expect(writes[0]?.body).toEqual({
      groupId: sub14.id,
      date: TODAY,
      startTime: '19:00',
      endTime: '20:30',
      locationId: GYM.id,
    });
    expect(await inToasts().findByText('Treino atribuído.')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    const list = await screen.findByRole('list', { name: 'Treinos agendados' });
    expect(within(list).getByRole('link')).toHaveTextContent('Sub-14 manhã');
  });

  it('sends only the group and the date when the rest is left empty', async () => {
    openTraining();
    const writes = mockWrite('post', ASSIGN_PATH, { status: 201, body: assignment() });
    const { user, within: dialog } = await openDialog();

    await pick(user, await dialog.findByRole('combobox', { name: 'Grupo' }), sub14.id);
    await user.clear(dialog.getByLabelText('Data'));
    await user.type(dialog.getByLabelText('Data'), '20112026');
    await user.click(dialog.getByRole('button', { name: 'Atribuir' }));

    await waitFor(() => expect(writes).toHaveLength(1));
    // A past date is allowed (M5-D8).
    expect(writes[0]?.body).toEqual({ groupId: sub14.id, date: '2026-11-20' });
  });

  it('offers a coach only the groups they coach and the active locations', async () => {
    const { groups } = openTraining();
    const places = mockLocations([
      ...locations,
      { id: 'location-old', name: 'Quadra antiga', address: null, active: false },
    ]);
    const { user, within: dialog } = await openDialog();

    await inList(user, await dialog.findByRole('combobox', { name: 'Grupo' }), (list) =>
      within(list).findByRole('option', { name: sub14.name }),
    );
    await waitFor(() => expect(groups[0]?.url.searchParams.get('mine')).toBe('true'));
    await inList(user, dialog.getByRole('combobox', { name: 'Local (opcional)' }), async (list) => {
      expect(await within(list).findByRole('option', { name: TRACK.name })).toBeInTheDocument();
      expect(within(list).queryByRole('option', { name: 'Quadra antiga' })).not.toBeInTheDocument();
    });
    expect(places[0]?.url.searchParams.get('includeInactive')).toBeNull();
  });

  it('offers management every group', async () => {
    const { groups } = openTraining(managementOnlyUser);
    const { user, within: dialog } = await openDialog();

    await inList(user, await dialog.findByRole('combobox', { name: 'Grupo' }), async (list) => {
      expect(await within(list).findByRole('option', { name: sub14.name })).toBeInTheDocument();
      expect(within(list).getByRole('option', { name: sub16.name })).toBeInTheDocument();
    });
    expect(groups[0]?.url.searchParams.get('mine')).toBeNull();
  });

  it('tells a coach with no group to pick an athlete', async () => {
    mockSession(ownerUser);
    mockTraining(training());
    mockTrainingAssignments([]);
    mockGroupList([]);
    mockLocations();
    renderRoutes(`/treinos/${TRAINING_ID}`);
    const { within: dialog } = await openDialog();

    expect(
      await dialog.findByText('Nenhum grupo disponível. Você ainda pode escolher um atleta.'),
    ).toBeInTheDocument();
  });

  it('sends the athlete picked from the picker, searching by name', async () => {
    openTraining();
    const picker = mockPicker([pickerItem('athlete-ana', 'Ana Lima')]);
    const writes = mockWrite('post', ASSIGN_PATH, {
      status: 201,
      body: assignment({ target: anaTarget }),
    });
    const { user, within: dialog } = await openDialog();

    await user.click(dialog.getByRole('radio', { name: 'Um atleta' }));
    await user.type(dialog.getByRole('searchbox', { name: 'Buscar atleta por nome' }), 'ana');
    await waitFor(() => expect(picker.at(-1)?.url.searchParams.get('search')).toBe('ana'));
    await user.click(await dialog.findByRole('radio', { name: /Ana Lima/ }));
    expect(dialog.getByText('Selecionado: Ana Lima')).toBeInTheDocument();
    await user.click(dialog.getByRole('button', { name: 'Atribuir' }));

    await waitFor(() => expect(writes).toHaveLength(1));
    expect(writes[0]?.body).toEqual({ athleteId: 'athlete-ana', date: TODAY });
  });

  it('refreshes the list even when the dialog is cancelled while sending', async () => {
    const { scheduled } = openTraining();
    const answer = deferred();
    const created = assignment();
    const writes = mockWrite('post', ASSIGN_PATH, {
      status: 201,
      body: created,
      hold: answer.promise,
      onSuccess: () => {
        scheduled.assignments = [created];
      },
    });
    const { user, within: dialog } = await openDialog();

    await pick(user, await dialog.findByRole('combobox', { name: 'Grupo' }), sub14.id);
    await user.click(dialog.getByRole('button', { name: 'Atribuir' }));
    await waitFor(() => expect(writes).toHaveLength(1));
    await user.click(dialog.getByRole('button', { name: 'Cancelar' }));
    answer.release();

    const list = await screen.findByRole('list', { name: 'Treinos agendados' });
    expect(within(list).getByRole('link')).toHaveTextContent('Sub-14 manhã');
    // The confirmation belonged to the dialog the coach left.
    expect(inToasts().queryByText('Treino atribuído.')).not.toBeInTheDocument();
  });

  it('asks for a target and a valid time range before sending', async () => {
    openTraining();
    const writes = mockWrite('post', ASSIGN_PATH, { status: 201, body: assignment() });
    const { user, within: dialog } = await openDialog();

    await user.click(dialog.getByRole('button', { name: 'Atribuir' }));
    expect(await dialog.findByText('Escolha um grupo.')).toBeInTheDocument();

    mockPicker([]);
    await user.click(dialog.getByRole('radio', { name: 'Um atleta' }));
    await user.click(dialog.getByRole('button', { name: 'Atribuir' }));
    expect(await dialog.findByText('Escolha um atleta.')).toBeInTheDocument();

    await user.click(dialog.getByRole('radio', { name: 'Um grupo' }));
    await pick(user, await dialog.findByRole('combobox', { name: 'Grupo' }), sub14.id);
    await user.type(dialog.getByLabelText('Início (opcional)'), '20:00');
    await user.type(dialog.getByLabelText('Término (opcional)'), '19:00');
    await user.clear(dialog.getByLabelText('Data'));
    await user.click(dialog.getByRole('button', { name: 'Atribuir' }));

    expect(await dialog.findByText('Informe a data.')).toBeInTheDocument();
    expect(
      dialog.getByText('O horário de término precisa ser depois do início.'),
    ).toBeInTheDocument();
    expect(writes).toHaveLength(0);
  });

  it('shows a 403 in Portuguese and keeps what was chosen', async () => {
    openTraining();
    mockWrite('post', ASSIGN_PATH, { status: 403, code: 'forbidden', message: 'Forbidden' });
    const { user, within: dialog } = await openDialog();

    await pick(user, await dialog.findByRole('combobox', { name: 'Grupo' }), sub14.id);
    await user.click(dialog.getByRole('button', { name: 'Atribuir' }));

    expect(await dialog.findByText('Você não tem permissão para fazer isto.')).toBeInTheDocument();
    expect(dialog.getByRole('combobox', { name: 'Grupo' })).toHaveValue(sub14.id);
  });

  it('shows the API message of a 409', async () => {
    openTraining();
    const message = 'Este grupo está desativado e não recebe novos treinos. Reative o grupo antes.';
    mockWrite('post', ASSIGN_PATH, { status: 409, code: 'group_inactive', message });
    const { user, within: dialog } = await openDialog();

    await pick(user, await dialog.findByRole('combobox', { name: 'Grupo' }), sub14.id);
    await user.click(dialog.getByRole('button', { name: 'Atribuir' }));

    expect(await dialog.findByText(message)).toBeInTheDocument();
  });

  it('never shows the text of an unexpected error', async () => {
    openTraining();
    mockWrite('post', ASSIGN_PATH, { status: 500, code: 'internal', message: 'stack trace' });
    const { user, within: dialog } = await openDialog();

    await pick(user, await dialog.findByRole('combobox', { name: 'Grupo' }), sub14.id);
    await user.click(dialog.getByRole('button', { name: 'Atribuir' }));

    expect(
      await dialog.findByText('Não foi possível concluir a ação. Tente novamente.'),
    ).toBeInTheDocument();
    expect(dialog.queryByText('stack trace')).not.toBeInTheDocument();
  });

  it.each([
    ['groups', '*/api/groups', 'Não foi possível carregar os grupos.', 'Tentar novamente'],
    [
      'locations',
      '*/api/catalogs/locations',
      'Não foi possível carregar os locais.',
      'Carregar os locais novamente',
    ],
  ])('offers a retry when the %s fail to load', async (_, path, message, retry) => {
    openTraining();
    let fail = true;
    server.use(
      http.get(path, () =>
        fail
          ? HttpResponse.json(errorBody('internal', 'boom'), { status: 500 })
          : HttpResponse.json([]),
      ),
    );
    const { user, within: dialog } = await openDialog();

    expect(await dialog.findByText(message)).toBeInTheDocument();
    fail = false;
    await user.click(dialog.getByRole('button', { name: retry }));

    await waitFor(() => expect(dialog.queryByText(message)).not.toBeInTheDocument());
  });

  it('shows the picker loading failure and the empty search', async () => {
    openTraining();
    let fail = true;
    server.use(
      http.get('*/api/athletes/picker', () =>
        fail
          ? HttpResponse.json(errorBody('internal', 'boom'), { status: 500 })
          : HttpResponse.json({ athletes: [], page: 1, pageSize: 20, total: 0 }),
      ),
    );
    const { user, within: dialog } = await openDialog();

    await user.click(dialog.getByRole('radio', { name: 'Um atleta' }));
    expect(await dialog.findByText('Não foi possível carregar os atletas.')).toBeInTheDocument();
    fail = false;
    await user.click(dialog.getByRole('button', { name: 'Tentar novamente' }));

    expect(await dialog.findByText('Nenhum atleta encontrado.')).toBeInTheDocument();
  });
});
