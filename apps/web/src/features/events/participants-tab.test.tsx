import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { errorBody } from '@/test/api-mocks';
import { server } from '@/test/msw-server';
import { inToasts } from '@/test/render-routes';
import {
  ANA,
  BRUNO,
  CARLA,
  card,
  checklistRow,
  listRow,
  mockChecklist,
  mockParticipantList,
  openParticipants,
  participationOf,
} from './participant-fixtures';
import { CATEGORY_14, mockWrite, useFixedToday } from './test-fixtures';

useFixedToday();

const cancelled = { cancelledAt: '2026-12-02T12:00:00.000Z', cancelReason: 'Chuva forte' };

describe('the "Participantes" tab', () => {
  it('is reached from "Detalhes" and keeps the tab in the address', async () => {
    mockParticipantList(() => [listRow(ANA)]);
    const { user, router } = await openParticipants({ coach: true });
    await user.click(screen.getByRole('tab', { name: 'Detalhes' }));
    expect(screen.queryByRole('button', { name: 'Convocar' })).toBeNull();
    await user.click(screen.getByRole('tab', { name: 'Participantes' }));
    expect(router.state.location.search).toContain('aba=participantes');
    expect(await card('Ana Lima')).toBeVisible();
  });

  it('shows one card per athlete with category, answer and disciplines', async () => {
    mockParticipantList(() => [
      listRow(ANA, {
        rsvp: 'yes',
        disciplines: [{ id: 'disc-1', name: '100 m' }],
        warnings: ['individual_disciplines_over_limit'],
      }),
      listRow(BRUNO),
    ]);
    await openParticipants({ coach: true });
    const ana = await card('Ana Lima');
    expect(within(ana).getByText('Sub-14')).toBeVisible();
    expect(within(ana).getByText('100 m')).toBeVisible();
    expect(within(ana).getByText('Sub-14 e Sub-16: mais de 3 provas individuais')).toBeVisible();
    expect(within(ana).getByRole('button', { name: 'Vou' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    const bruno = await card('Bruno Souza');
    expect(within(bruno).getByText('Sem resposta')).toBeVisible();
    expect(within(bruno).getByText('Nenhuma prova')).toBeVisible();
  });

  it('has loading, empty and error states', async () => {
    server.use(
      http.get('*/api/events/:id/participations', () => new HttpResponse(null, { status: 500 })),
    );
    await openParticipants({ coach: true });
    expect(await screen.findByText('Não foi possível carregar os participantes.')).toBeVisible();
    mockParticipantList(() => []);
    await userEvent.setup().click(screen.getByRole('button', { name: 'Tentar novamente' }));
    expect(await screen.findByText('Nenhum atleta neste evento ainda.')).toBeVisible();
  });

  it('answers on behalf of the family', async () => {
    let rows = [listRow(ANA)];
    mockParticipantList(() => rows);
    const bodies: unknown[] = [];
    server.use(
      http.put('*/api/participations/:id/rsvp', async ({ request, params }) => {
        bodies.push([params.id, await request.json()]);
        rows = [listRow(ANA, { rsvp: 'no' })];
        return HttpResponse.json({});
      }),
    );
    const { user } = await openParticipants({ coach: true });
    await user.click(within(await card('Ana Lima')).getByRole('button', { name: 'Não vou' }));
    await waitFor(async () =>
      expect(
        within(await card('Ana Lima')).getByRole('button', { name: 'Não vou' }),
      ).toHaveAttribute('aria-pressed', 'true'),
    );
    expect(bodies).toEqual([[participationOf(ANA), { rsvp: 'no' }]]);
  });

  it('shows why an answer was refused', async () => {
    mockParticipantList(() => [listRow(ANA)]);
    server.use(
      http.put('*/api/participations/:id/rsvp', () =>
        HttpResponse.json(errorBody('event_cancelled', 'Este evento foi cancelado.'), {
          status: 409,
        }),
      ),
    );
    const { user } = await openParticipants({ coach: true });
    const ana = await card('Ana Lima');
    await user.click(within(ana).getByRole('button', { name: 'Vou' }));
    expect(await inToasts().findByRole('alert')).toHaveTextContent('Este evento foi cancelado.');
  });

  it('removes an athlete after a confirmation', async () => {
    let rows = [listRow(ANA)];
    mockParticipantList(() => rows);
    const bodies = mockWrite('delete', '*/api/events/:id/participations/:participationId', () => {
      rows = [];
      return new HttpResponse(null, { status: 204 });
    });
    const { user } = await openParticipants({ coach: true });
    await user.click(within(await card('Ana Lima')).getByRole('button', { name: 'Remover' }));
    const dialog = screen.getByRole('alertdialog', { name: 'Remover Ana Lima do evento?' });
    await user.click(within(dialog).getByRole('button', { name: 'Remover' }));
    expect(await screen.findByText('Nenhum atleta neste evento ainda.')).toBeVisible();
    expect(bodies).toHaveLength(1);
  });

  it('explains why an athlete with records cannot be removed', async () => {
    mockParticipantList(() => [listRow(ANA)]);
    const message =
      'Este atleta já tem resultado, autorização de viagem ou chamada no evento. Retire-o da chamada antes de remover.';
    mockWrite('delete', '*/api/events/:id/participations/:participationId', () =>
      HttpResponse.json(errorBody('participation_has_records', message), { status: 409 }),
    );
    const { user } = await openParticipants({ coach: true });
    await user.click(within(await card('Ana Lima')).getByRole('button', { name: 'Remover' }));
    const dialog = screen.getByRole('alertdialog');
    await user.click(within(dialog).getByRole('button', { name: 'Remover' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(message);
  });

  it('does not offer to remove an athlete who already sent the authorization', async () => {
    mockChecklist(() => [
      checklistRow(ANA, {
        travelAuthorization: { required: true, status: 'pending', overdue: false },
      }),
      checklistRow(BRUNO),
    ]);
    await openParticipants();
    expect(within(await card('Ana Lima')).queryByRole('button', { name: 'Remover' })).toBeNull();
    expect(
      within(await card('Bruno Souza')).getByRole('button', { name: 'Remover' }),
    ).toBeVisible();
  });

  it('offers no change on a cancelled event: convoke', async () => {
    mockParticipantList(() => [listRow(ANA)]);
    await openParticipants({ coach: true, event: cancelled });
    await card('Ana Lima');
    expect(screen.queryByRole('button', { name: 'Convocar' })).toBeNull();
  });

  it('offers no change on a cancelled event: answer', async () => {
    mockParticipantList(() => [listRow(ANA)]);
    await openParticipants({ coach: true, event: cancelled });
    const ana = await card('Ana Lima');
    expect(within(ana).queryByRole('button', { name: 'Vou' })).toBeNull();
    expect(within(ana).queryByRole('button', { name: 'Não vou' })).toBeNull();
    expect(within(ana).getByText('Sem resposta')).toBeVisible();
  });

  it('offers no change on a cancelled event: disciplines', async () => {
    mockParticipantList(() => [listRow(ANA)]);
    await openParticipants({ coach: true, event: cancelled });
    const ana = await card('Ana Lima');
    expect(within(ana).queryByRole('button', { name: 'Editar provas' })).toBeNull();
  });

  it('offers no change on a cancelled event: a sent term can only be read', async () => {
    mockChecklist(() => [
      checklistRow(ANA, {
        travelAuthorization: { required: true, status: 'pending', overdue: false },
      }),
    ]);
    await openParticipants({ event: cancelled });
    const ana = await card('Ana Lima');
    expect(within(ana).getByRole('button', { name: 'Ver autorização' })).toBeVisible();
    expect(within(ana).queryByRole('button', { name: 'Editar provas' })).toBeNull();
  });

  it('offers no change on a cancelled event: remove', async () => {
    mockParticipantList(() => [listRow(ANA)]);
    await openParticipants({ coach: true, event: cancelled });
    const ana = await card('Ana Lima');
    expect(within(ana).queryByRole('button', { name: 'Remover' })).toBeNull();
  });
});

describe('"Só pendências"', () => {
  it('keeps who is not ready and lists apart who is not going (management)', async () => {
    mockChecklist(() => [
      checklistRow(ANA, {
        rsvp: 'yes',
        checklist: { documents: [], cbatWarnings: [], ready: true },
      }),
      checklistRow(BRUNO),
      checklistRow(CARLA, { rsvp: 'no' }),
    ]);
    const { user } = await openParticipants();
    await card('Ana Lima');
    const absent = screen.getByRole('list', { name: 'Não vão' });
    expect(within(absent).getByRole('listitem', { name: 'Carla Dias' })).toBeVisible();

    await user.click(screen.getByLabelText('Só pendências'));
    expect(screen.queryByRole('listitem', { name: 'Ana Lima' })).toBeNull();
    expect(screen.queryByRole('listitem', { name: 'Carla Dias' })).toBeNull();
    expect(screen.getByRole('listitem', { name: 'Bruno Souza' })).toBeVisible();
  });

  it('judges an event that is not a competition by answer and authorization', async () => {
    mockChecklist(() => [
      checklistRow(ANA, {
        rsvp: 'yes',
        checklist: null,
        travelAuthorization: { required: true, status: 'pending', overdue: false },
      }),
      checklistRow(BRUNO, {
        rsvp: 'yes',
        checklist: null,
        travelAuthorization: { required: false, status: 'missing', overdue: false },
      }),
    ]);
    const { user } = await openParticipants({ event: { type: 'meeting' } });
    await card('Ana Lima');
    await user.click(screen.getByLabelText('Só pendências'));
    expect(screen.getByRole('listitem', { name: 'Ana Lima' })).toBeVisible();
    expect(screen.queryByRole('listitem', { name: 'Bruno Souza' })).toBeNull();
  });

  it('keeps who has not answered for a coach, and says when there is none', async () => {
    mockParticipantList(() => [listRow(ANA, { rsvp: 'yes' })]);
    const { user } = await openParticipants({ coach: true });
    await card('Ana Lima');
    await user.click(screen.getByLabelText('Só pendências'));
    expect(screen.queryByRole('listitem', { name: 'Ana Lima' })).toBeNull();
    expect(screen.getByText('Nenhuma pendência.')).toBeVisible();
  });
});

describe('convoking', () => {
  const group = {
    id: 'g0000000-0000-4000-8000-000000000001',
    name: 'Velocistas',
    memberCount: 12,
    active: true,
    color: null,
    coaches: [],
    modalities: [],
    recommendedCategory: null,
    recommendedLevel: null,
    createdAt: '2026-12-01T12:00:00.000Z',
  };
  const pickerPage = {
    athletes: [
      { id: CARLA, fullName: 'Carla Dias', category: null, technicalLevel: null, modalities: [] },
    ],
    total: 1,
    page: 1,
    pageSize: 20,
  };

  function mockChoices() {
    const groupUrls: URL[] = [];
    server.use(
      http.get('*/api/groups', ({ request }) => {
        groupUrls.push(new URL(request.url));
        return HttpResponse.json([group]);
      }),
      http.get('*/api/athletes/picker', () => HttpResponse.json(pickerPage)),
    );
    return groupUrls;
  }

  it('sends groups and athletes and shows who was skipped and why', async () => {
    let rows = [listRow(ANA)];
    mockParticipantList(() => rows);
    const groupUrls = mockChoices();
    const bodies = mockWrite('post', '*/api/events/:id/convocations', () => {
      rows = [listRow(ANA), listRow(CARLA)];
      return HttpResponse.json({
        added: [{ athleteId: CARLA, participationId: participationOf(CARLA), name: 'Carla Dias' }],
        skipped: [
          { athleteId: ANA, name: 'Ana Lima', reason: 'already_participating' },
          { athleteId: BRUNO, name: 'Bruno Souza', reason: 'athlete_inactive' },
        ],
      });
    });
    const { user } = await openParticipants({ coach: true });
    await card('Ana Lima');
    await user.click(screen.getByRole('button', { name: 'Convocar' }));
    const dialog = screen.getByRole('dialog', { name: 'Convocar' });
    const submit = within(dialog).getByRole('button', { name: 'Convocar' });
    expect(submit).toBeDisabled();
    await user.click(await within(dialog).findByLabelText(/Velocistas/));
    expect(within(dialog).getByText('12 atletas')).toBeVisible();
    await user.click(await within(dialog).findByLabelText(/Carla Dias/));
    await user.click(submit);

    const skipped = await within(dialog).findByRole('list', { name: 'Ficaram de fora' });
    expect(within(skipped).getByRole('listitem', { name: 'Ana Lima' })).toHaveTextContent(
      'Já está no evento',
    );
    expect(within(skipped).getByRole('listitem', { name: 'Bruno Souza' })).toHaveTextContent(
      'Atleta inativo',
    );
    expect(within(dialog).getByText('1 atleta convocado.')).toBeVisible();
    expect(bodies).toEqual([{ groupIds: [group.id], athleteIds: [CARLA] }]);
    expect(groupUrls[0]?.searchParams.get('active')).toBe('true');
    await user.click(within(dialog).getByRole('button', { name: 'Concluir' }));
    expect(await card('Carla Dias')).toBeVisible();
  });

  it('tries the groups again without convoking', async () => {
    mockParticipantList(() => []);
    mockChoices();
    server.use(http.get('*/api/groups', () => new HttpResponse(null, { status: 500 })));
    const bodies = mockWrite('post', '*/api/events/:id/convocations', () =>
      HttpResponse.json({ added: [], skipped: [] }),
    );
    const { user } = await openParticipants({ coach: true });
    await user.click(await screen.findByRole('button', { name: 'Convocar' }));
    const dialog = screen.getByRole('dialog', { name: 'Convocar' });
    await user.click(await within(dialog).findByLabelText(/Carla Dias/));
    await within(dialog).findByText('Não foi possível carregar os grupos.');
    mockChoices();
    await user.click(within(dialog).getByRole('button', { name: 'Tentar novamente' }));
    expect(await within(dialog).findByLabelText(/Velocistas/)).toBeVisible();
    expect(bodies).toEqual([]);
  });

  it('shows the message of a refused convocation', async () => {
    mockParticipantList(() => []);
    mockChoices();
    mockWrite('post', '*/api/events/:id/convocations', () =>
      HttpResponse.json(errorBody('group_not_found', 'Grupo não encontrado.'), { status: 400 }),
    );
    const { user } = await openParticipants({ coach: true });
    await user.click(await screen.findByRole('button', { name: 'Convocar' }));
    const dialog = screen.getByRole('dialog', { name: 'Convocar' });
    await user.click(await within(dialog).findByLabelText(/Velocistas/));
    await user.click(within(dialog).getByRole('button', { name: 'Convocar' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Grupo não encontrado.');
  });
});

describe('disciplines', () => {
  const discipline = (id: string, name: string) => ({
    id,
    name,
    active: true,
    better: 'lower',
    code: null,
    distanceM: null,
    kind: 'individual',
    measurement: 'time',
    modalityId: 'm1',
    official: true,
    windMeasured: false,
  });
  const d100 = discipline('f0000000-0000-4000-8000-000000000100', '100 m');
  const d800 = discipline('f0000000-0000-4000-8000-000000000800', '800 m');
  const old = { id: 'f0000000-0000-4000-8000-000000000060', name: '60 m' };

  function mockCatalog() {
    const programme: string[] = [];
    server.use(
      http.get('*/api/catalogs/disciplines', () => HttpResponse.json([d100, d800])),
      http.get('*/api/catalogs/disciplines/programme', ({ request }) => {
        const query = new URL(request.url).searchParams;
        programme.push(`${query.get('categoryId')}:${query.get('sex')}`);
        return HttpResponse.json([d800]);
      }),
    );
    return programme;
  }

  it.each(['female', 'male'] as const)(
    "asks only the programme of a %s athlete's sex",
    async (sex) => {
      mockParticipantList(() => [listRow(ANA, { sex })]);
      const programme = mockCatalog();
      const { user } = await openParticipants({ coach: true });
      await user.click(
        within(await card('Ana Lima')).getByRole('button', { name: 'Editar provas' }),
      );
      await within(screen.getByRole('dialog')).findByRole('group', {
        name: 'Sugeridas para as categorias do evento',
      });
      expect(programme).toEqual([`${CATEGORY_14}:${sex}`]);
    },
  );

  it("suggests the event categories' programme, keeps a deactivated one and saves", async () => {
    mockParticipantList(() => [listRow(ANA, { disciplines: [old], sex: null })]);
    const programme = mockCatalog();
    const bodies: unknown[] = [];
    server.use(
      http.put('*/api/participations/:id/disciplines', async ({ request }) => {
        bodies.push(await request.json());
        return HttpResponse.json({ disciplineIds: [], warnings: [] });
      }),
    );
    const { user } = await openParticipants({ coach: true });
    await user.click(within(await card('Ana Lima')).getByRole('button', { name: 'Editar provas' }));
    const dialog = screen.getByRole('dialog', { name: 'Provas de Ana Lima' });
    const suggested = await within(dialog).findByRole('group', {
      name: 'Sugeridas para as categorias do evento',
    });
    expect(within(suggested).getByLabelText('800 m')).not.toBeChecked();
    expect(within(dialog).getByLabelText('60 m')).toBeChecked();
    // No sex recorded: both programmes.
    expect(programme.sort()).toEqual([`${CATEGORY_14}:female`, `${CATEGORY_14}:male`]);

    await user.click(within(dialog).getByLabelText('100 m'));
    await user.type(within(dialog).getByLabelText('Buscar prova'), '800');
    expect(within(dialog).queryByLabelText('100 m')).toBeNull();
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    // What the search hid stays chosen.
    expect(bodies).toEqual([{ disciplineIds: [old.id, d100.id] }]);
  });

  it('shows the warnings the API answers with', async () => {
    mockParticipantList(() => [listRow(ANA)]);
    mockCatalog();
    server.use(
      http.put('*/api/participations/:id/disciplines', () =>
        HttpResponse.json({
          disciplineIds: [d100.id],
          warnings: ['individual_disciplines_over_limit'],
        }),
      ),
    );
    const { user } = await openParticipants({ coach: true });
    await user.click(within(await card('Ana Lima')).getByRole('button', { name: 'Editar provas' }));
    const dialog = screen.getByRole('dialog');
    await user.click(await within(dialog).findByLabelText('100 m'));
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));
    expect(
      await within(dialog).findByText('Sub-14 e Sub-16: mais de 3 provas individuais'),
    ).toBeVisible();
    await user.click(within(dialog).getByRole('button', { name: 'Concluir' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('shows the message for a deactivated discipline', async () => {
    mockParticipantList(() => [listRow(ANA)]);
    mockCatalog();
    server.use(
      http.put('*/api/participations/:id/disciplines', () =>
        HttpResponse.json(errorBody('discipline_inactive', 'Esta prova está desativada.'), {
          status: 409,
        }),
      ),
    );
    const { user } = await openParticipants({ coach: true });
    await user.click(within(await card('Ana Lima')).getByRole('button', { name: 'Editar provas' }));
    const dialog = screen.getByRole('dialog');
    await user.click(await within(dialog).findByLabelText('100 m'));
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'Esta prova está desativada.',
    );
  });

  it('uses 44 px targets', async () => {
    mockParticipantList(() => [listRow(ANA)]);
    await openParticipants({ coach: true });
    const ana = await card('Ana Lima');
    for (const name of ['Vou', 'Não vou', 'Editar provas', 'Remover']) {
      expect(within(ana).getByRole('button', { name })).toHaveClass('min-h-11');
    }
  });
});
