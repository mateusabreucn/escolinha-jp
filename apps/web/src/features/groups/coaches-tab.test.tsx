import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { coachUser } from '@/test/api-mocks';
import { server } from '@/test/msw-server';
import {
  bia,
  caioLead,
  deferred,
  exCoach,
  group,
  managementUser,
  mockGroupWrite,
  outsiderCoachUser,
  sub14,
} from './test-fixtures';
import { openGroup, useFixedToday } from './test-helpers';

useFixedToday();

async function openCoachesTab(user = userEvent.setup()) {
  await user.click(await screen.findByRole('tab', { name: 'Treinadores' }));
  return { user, list: await screen.findByRole('list', { name: 'Treinadores do grupo' }) };
}

describe('coaches tab', () => {
  it('lists the lead and the assistants with their role', async () => {
    openGroup(managementUser, sub14);
    const { list } = await openCoachesTab();
    expect(within(list).getByRole('listitem', { name: 'Caio Treinador' })).toHaveTextContent(
      'Treinador(a) responsável',
    );
    expect(within(list).getByRole('listitem', { name: 'Bia Auxiliar' })).toHaveTextContent(
      'Auxiliar',
    );
  });

  it('flags a coach who lost the role', async () => {
    openGroup(managementUser, group({ id: 'g-x', name: 'Grupo X', coaches: [caioLead, exCoach] }));
    const { list } = await openCoachesTab();
    const flagged = within(list).getByRole('listitem', { name: 'Davi Ex-treinador' });
    expect(within(flagged).getByText('Perdeu o papel de treinador(a)')).toBeVisible();
    expect(within(list).getByRole('listitem', { name: 'Caio Treinador' })).not.toHaveTextContent(
      'Perdeu o papel',
    );
  });

  it('says so when the group has no coach', async () => {
    openGroup(managementUser, group({ id: 'g-none', name: 'Sem treinador', coaches: [] }));
    await userEvent.setup().click(await screen.findByRole('tab', { name: 'Treinadores' }));
    expect(await screen.findByText('Este grupo ainda não tem treinador(a).')).toBeVisible();
  });

  it('is read only for a coach who is not on the group', async () => {
    openGroup(outsiderCoachUser, sub14);
    const { list } = await openCoachesTab();
    expect(within(list).queryByRole('combobox')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Salvar treinadores' })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Adicionar treinador(a)')).not.toBeInTheDocument();
  });
});

describe('editing the coaches', () => {
  it('adds a coach, changes a role and saves { coachId, role } for each', async () => {
    openGroup(managementUser, sub14);
    const writes = mockGroupWrite('put', '/g-sub14/coaches', { status: 200, body: sub14 });
    const { user, list } = await openCoachesTab();

    expect(screen.getByRole('button', { name: 'Salvar treinadores' })).toBeDisabled();
    await user.selectOptions(
      within(list).getByLabelText('Função de Bia Auxiliar'),
      'Treinador(a) responsável',
    );
    const picker = await screen.findByLabelText('Adicionar treinador(a)');
    // Only coaches not yet on the group are offered.
    expect(
      within(picker).queryByRole('option', { name: 'Caio Treinador' }),
    ).not.toBeInTheDocument();
    await user.selectOptions(picker, 'Eva Velocista');
    await user.click(screen.getByRole('button', { name: 'Incluir' }));
    expect(within(list).getByRole('listitem', { name: 'Eva Velocista' })).toHaveTextContent(
      'Auxiliar',
    );

    await user.click(screen.getByRole('button', { name: 'Salvar treinadores' }));
    await screen.findByText('Treinadores salvos.');
    expect(writes[0]?.body).toEqual({
      coaches: [
        { coachId: 'coach-caio', role: 'lead' },
        { coachId: 'coach-bia', role: 'lead' },
        { coachId: 'coach-eva', role: 'assistant' },
      ],
    });
  });

  it('removes a coach from the list', async () => {
    openGroup(managementUser, sub14);
    const writes = mockGroupWrite('put', '/g-sub14/coaches', { status: 200, body: sub14 });
    const { user } = await openCoachesTab();
    await user.click(screen.getByRole('button', { name: 'Remover Bia Auxiliar' }));
    await user.click(screen.getByRole('button', { name: 'Salvar treinadores' }));
    await screen.findByText('Treinadores salvos.');
    expect(writes[0]?.body).toEqual({ coaches: [{ coachId: 'coach-caio', role: 'lead' }] });
  });

  it('refuses to save without a lead and sends nothing', async () => {
    openGroup(managementUser, sub14);
    const writes = mockGroupWrite('put', '/g-sub14/coaches', { status: 200, body: sub14 });
    const { user } = await openCoachesTab();
    await user.click(screen.getByRole('button', { name: 'Remover Caio Treinador' }));
    await user.click(screen.getByRole('button', { name: 'Salvar treinadores' }));
    expect(
      await screen.findByText('Escolha ao menos um(a) treinador(a) responsável ativo(a).'),
    ).toBeVisible();
    expect(writes).toHaveLength(0);
  });

  it('does not count a coach who lost the role as the lead', async () => {
    openGroup(
      managementUser,
      group({
        id: 'g-ghost',
        name: 'Grupo fantasma',
        coaches: [{ ...exCoach, role: 'lead' }, bia],
      }),
    );
    const writes = mockGroupWrite('put', '/g-ghost/coaches', { status: 200, body: sub14 });
    const { user } = await openCoachesTab();
    await user.click(screen.getByRole('button', { name: 'Remover Bia Auxiliar' }));
    await user.click(screen.getByRole('button', { name: 'Salvar treinadores' }));
    expect(
      await screen.findByText('Escolha ao menos um(a) treinador(a) responsável ativo(a).'),
    ).toBeVisible();
    expect(writes).toHaveLength(0);
  });

  it('keeps an ex-coach in the saved list unless it is removed', async () => {
    let current = group({ id: 'g-x', name: 'Grupo X', coaches: [caioLead, bia, exCoach] });
    openGroup(managementUser, current);
    // The server keeps what was saved, so the page reloads the new list.
    const writes: unknown[] = [];
    server.use(
      http.get('*/api/groups/g-x', () => HttpResponse.json(current)),
      http.put('*/api/groups/g-x/coaches', async ({ request }) => {
        const body = (await request.json()) as { coaches: { coachId: string }[] };
        writes.push(body);
        const all = [caioLead, bia, exCoach];
        current = {
          ...current,
          coaches: body.coaches.flatMap(({ coachId }) => all.filter((c) => c.coachId === coachId)),
        };
        return HttpResponse.json(current);
      }),
    );
    const { user } = await openCoachesTab();

    await user.click(screen.getByRole('button', { name: 'Remover Bia Auxiliar' }));
    await user.click(screen.getByRole('button', { name: 'Salvar treinadores' }));
    await screen.findByText('Treinadores salvos.');
    expect(writes[0]).toEqual({
      coaches: [
        { coachId: 'coach-caio', role: 'lead' },
        { coachId: 'coach-davi', role: 'assistant' },
      ],
    });

    await user.click(await screen.findByRole('button', { name: 'Remover Davi Ex-treinador' }));
    await user.click(screen.getByRole('button', { name: 'Salvar treinadores' }));
    await waitFor(() => expect(writes).toHaveLength(2));
    expect(writes[1]).toEqual({ coaches: [{ coachId: 'coach-caio', role: 'lead' }] });
  });

  it('puts the list back with "Descartar"', async () => {
    openGroup(managementUser, sub14);
    const { user, list } = await openCoachesTab();
    await user.click(screen.getByRole('button', { name: 'Remover Bia Auxiliar' }));
    expect(within(list).queryByRole('listitem', { name: 'Bia Auxiliar' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Descartar' }));
    expect(within(list).getByRole('listitem', { name: 'Bia Auxiliar' })).toBeVisible();
  });

  it('shows the API refusal in Portuguese', async () => {
    openGroup(managementUser, sub14);
    mockGroupWrite('put', '/g-sub14/coaches', {
      status: 400,
      code: 'invalid_coach',
      message: 'other text',
    });
    const { user } = await openCoachesTab();
    await user.click(screen.getByRole('button', { name: 'Remover Bia Auxiliar' }));
    await user.click(screen.getByRole('button', { name: 'Salvar treinadores' }));
    expect(
      await screen.findByText(
        'Escolha apenas treinadores(as) ativos(as). Alguém da lista não existe ou está inativo(a).',
      ),
    ).toBeVisible();
  });

  it('lets an assistant edit the list too', async () => {
    openGroup(coachUser, { ...sub14, coaches: [bia, { ...caioLead, role: 'assistant' }] });
    await openCoachesTab();
    expect(await screen.findByLabelText('Adicionar treinador(a)')).toBeVisible();
  });
});

describe('leaving the coaches draft while it saves', () => {
  /** Removes Bia, saves, and holds the answer; the group reads without her once it is sent. */
  async function saveWithoutBia() {
    openGroup(managementUser, sub14);
    let current = sub14;
    server.use(http.get('*/api/groups/g-sub14', () => HttpResponse.json(current)));
    const answer = deferred();
    const writes = mockGroupWrite('put', '/g-sub14/coaches', {
      status: 200,
      body: { ...sub14, coaches: [caioLead] },
      hold: answer.promise,
      onSuccess: () => {
        current = { ...sub14, coaches: [caioLead] };
      },
    });
    const { user, list } = await openCoachesTab();
    await user.click(within(list).getByRole('button', { name: 'Remover Bia Auxiliar' }));
    await user.click(screen.getByRole('button', { name: 'Salvar treinadores' }));
    await waitFor(() => expect(writes).toHaveLength(1));
    return { user, list, answer };
  }

  it('shows the saved list after "Descartar" was used while saving', async () => {
    const { user, list, answer } = await saveWithoutBia();
    await user.click(screen.getByRole('button', { name: 'Descartar' }));
    expect(within(list).getByRole('listitem', { name: 'Bia Auxiliar' })).toBeVisible();
    answer.release();

    await waitFor(() =>
      expect(
        within(list).queryByRole('listitem', { name: 'Bia Auxiliar' }),
      ).not.toBeInTheDocument(),
    );
    // The confirmation belonged to the draft that was dropped.
    expect(screen.queryByText('Treinadores salvos.')).not.toBeInTheDocument();
  });

  it('shows the saved list after the tab was left while saving', async () => {
    const { user, answer } = await saveWithoutBia();
    await user.click(screen.getByRole('tab', { name: 'Atletas' }));
    answer.release();
    const { list } = await openCoachesTab(user);

    await waitFor(() =>
      expect(
        within(list).queryByRole('listitem', { name: 'Bia Auxiliar' }),
      ).not.toBeInTheDocument(),
    );
    expect(screen.queryByText('Treinadores salvos.')).not.toBeInTheDocument();
  });
});
