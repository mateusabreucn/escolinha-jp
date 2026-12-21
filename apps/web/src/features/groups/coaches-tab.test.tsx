import type { CurrentUser, Group } from '@escolinha/api-client';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { adminUser, coachUser } from '@/test/api-mocks';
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
import { pick } from '@/test/select';

useFixedToday();

async function openCoachesTab(user = userEvent.setup()) {
  await user.click(await screen.findByRole('tab', { name: 'Treinadores' }));
  return { user, list: await screen.findByRole('list', { name: 'Treinadores do grupo' }) };
}

describe('coaches tab', () => {
  it('lists the coaches without calling anyone lead or assistant', async () => {
    openGroup(managementUser, sub14);
    const { list } = await openCoachesTab();
    expect(within(list).getByRole('listitem', { name: 'Caio Treinador' })).toBeVisible();
    expect(within(list).getByRole('listitem', { name: 'Bia Auxiliar' })).toBeVisible();
    expect(list).not.toHaveTextContent(/responsável|Treinador\(a\) auxiliar/);
    expect(within(list).getByRole('listitem', { name: 'Bia Auxiliar' })).toHaveTextContent(
      /^Bia AuxiliarRemover$/,
    );
    expect(within(list).queryByRole('combobox')).not.toBeInTheDocument();
  });

  it('shows only the names to a coach who is not on the group', async () => {
    openGroup(outsiderCoachUser, sub14);
    const { list } = await openCoachesTab();
    expect(within(list).getByRole('listitem', { name: 'Caio Treinador' })).toHaveTextContent(
      /^Caio Treinador$/,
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
  it('adds a coach and saves { coachId } for each, with no role', async () => {
    openGroup(managementUser, sub14);
    const writes = mockGroupWrite('put', '/g-sub14/coaches', { status: 200, body: sub14 });
    const { user, list } = await openCoachesTab();

    expect(screen.getByRole('button', { name: 'Salvar treinadores' })).toBeDisabled();
    const picker = await screen.findByLabelText('Adicionar treinador(a)');
    // Only coaches not yet on the group are offered.
    expect(
      within(picker).queryByRole('option', { name: 'Caio Treinador' }),
    ).not.toBeInTheDocument();
    await pick(user, picker, 'Eva Velocista');
    await user.click(screen.getByRole('button', { name: 'Incluir' }));
    expect(within(list).getByRole('listitem', { name: 'Eva Velocista' })).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Salvar treinadores' }));
    await screen.findByText('Treinadores salvos.');
    expect(writes[0]?.body).toEqual({
      coaches: [{ coachId: 'coach-caio' }, { coachId: 'coach-bia' }, { coachId: 'coach-eva' }],
    });
  });

  it('removes a coach from the list', async () => {
    openGroup(managementUser, sub14);
    const writes = mockGroupWrite('put', '/g-sub14/coaches', { status: 200, body: sub14 });
    const { user } = await openCoachesTab();
    await user.click(screen.getByRole('button', { name: 'Remover Bia Auxiliar' }));
    await user.click(screen.getByRole('button', { name: 'Salvar treinadores' }));
    await screen.findByText('Treinadores salvos.');
    expect(writes[0]?.body).toEqual({ coaches: [{ coachId: 'coach-caio' }] });
  });

  it('saves a list with no former lead: there is no lead rule', async () => {
    openGroup(managementUser, sub14);
    const writes = mockGroupWrite('put', '/g-sub14/coaches', { status: 200, body: sub14 });
    const { user } = await openCoachesTab();
    await user.click(screen.getByRole('button', { name: 'Remover Caio Treinador' }));
    await user.click(screen.getByRole('button', { name: 'Salvar treinadores' }));

    expect(await screen.findByText('Treinadores salvos.')).toBeVisible();
    expect(writes[0]?.body).toEqual({ coaches: [{ coachId: 'coach-bia' }] });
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
      coaches: [{ coachId: 'coach-caio' }, { coachId: 'coach-davi' }],
    });

    await user.click(await screen.findByRole('button', { name: 'Remover Davi Ex-treinador' }));
    await user.click(screen.getByRole('button', { name: 'Salvar treinadores' }));
    await waitFor(() => expect(writes).toHaveLength(2));
    expect(writes[1]).toEqual({ coaches: [{ coachId: 'coach-caio' }] });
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
    openGroup(coachUser, { ...sub14, coaches: [bia, caioLead] });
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

describe('removing yourself from the coaches (DEV-185)', () => {
  const WARNING = 'Você deixará de gerenciar este grupo.';
  const STAFF_WARNING = 'Você deixará de ser treinador(a) deste grupo.';
  const LEFT = 'Você saiu deste grupo.';
  const withoutCaio = { ...sub14, coaches: [bia] };
  const confirmation = () => screen.queryByRole('alertdialog', { name: 'Sair do grupo?' });

  /** Opens the tab and saves a list without Caio, whoever is signed in. */
  async function saveWithoutCaio(user: CurrentUser, group: Group = sub14) {
    openGroup(user, group);
    const opened = await openCoachesTab();
    await opened.user.click(screen.getByRole('button', { name: 'Remover Caio Treinador' }));
    await opened.user.click(screen.getByRole('button', { name: 'Salvar treinadores' }));
    return opened;
  }

  const confirmLeaving = (user: ReturnType<typeof userEvent.setup>) =>
    user.click(screen.getByRole('button', { name: 'Salvar e sair do grupo' }));

  /** The save succeeds and the group reads without Caio from then on, as the API would. */
  function mockSave(response: Partial<Parameters<typeof mockGroupWrite>[2]> = {}) {
    return mockGroupWrite('put', '/g-sub14/coaches', {
      status: 200,
      body: withoutCaio,
      onSuccess: () => {
        server.use(http.get('*/api/groups/g-sub14', () => HttpResponse.json(withoutCaio)));
      },
      ...response,
    });
  }

  it('asks first, and saves nothing yet', async () => {
    const writes = mockSave();
    await saveWithoutCaio(coachUser);

    expect(confirmation()).toHaveTextContent(WARNING);
    expect(writes).toHaveLength(0);
  });

  it('saves nothing when cancelled, and keeps the draft', async () => {
    const writes = mockSave();
    const { user, list } = await saveWithoutCaio(coachUser);

    await user.click(screen.getByRole('button', { name: 'Cancelar' }));

    expect(confirmation()).not.toBeInTheDocument();
    expect(
      within(list).queryByRole('listitem', { name: 'Caio Treinador' }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Salvar treinadores' })).toBeEnabled();
    expect(screen.queryByText(LEFT)).not.toBeInTheDocument();
    expect(writes).toHaveLength(0);
  });

  it('after confirming, says so outside the manage block and offers "Assumir grupo"', async () => {
    const reread = deferred();
    const writes = mockSave({
      onSuccess: () => {
        server.use(
          http.get('*/api/groups/g-sub14', async () => {
            await reread.promise;
            return HttpResponse.json(withoutCaio);
          }),
        );
      },
    });
    const { user } = await saveWithoutCaio(coachUser);

    await confirmLeaving(user);

    expect(await screen.findByRole('status')).toHaveTextContent(LEFT);
    expect(writes[0]?.body).toEqual({ coaches: [{ coachId: 'coach-bia' }] });
    expect(screen.getByRole('button', { name: 'Assumir grupo' })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Salvar treinadores' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Editar grupo' })).not.toBeInTheDocument();
    reread.release();
    // The note is not inside the tab: it stays when the tab changes.
    await user.click(screen.getByRole('tab', { name: 'Atletas' }));
    expect(screen.getByText(LEFT)).toBeVisible();
    expect(screen.queryByText('Treinadores salvos.')).not.toBeInTheDocument();
  });

  it('says so even when the tab was left while saving', async () => {
    const answer = deferred();
    const writes = mockSave({ hold: answer.promise });
    const { user } = await saveWithoutCaio(coachUser);
    await confirmLeaving(user);
    await waitFor(() => expect(writes).toHaveLength(1));

    await user.click(screen.getByRole('tab', { name: 'Atletas' }));
    answer.release();

    expect(await screen.findByText(LEFT)).toBeVisible();
  });

  it('claims nothing when the save is refused', async () => {
    mockSave({ status: 500, code: 'internal_error' });
    const { user } = await saveWithoutCaio(coachUser);

    await confirmLeaving(user);

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Não foi possível concluir a ação. Tente novamente.',
    );
    expect(screen.queryByText(LEFT)).not.toBeInTheDocument();
  });

  it.each([
    ['management', { ...managementUser, id: caioLead.userId, roles: ['management', 'coach'] }],
    ['an admin', { ...adminUser, id: caioLead.userId, roles: ['admin', 'coach'] }],
  ] satisfies [string, CurrentUser][])(
    'does not tell %s who coaches the group that they will stop managing it',
    async (_, staff) => {
      mockSave();
      const { user } = await saveWithoutCaio(staff);

      expect(confirmation()).toHaveTextContent(STAFF_WARNING);
      expect(confirmation()).not.toHaveTextContent(WARNING);
      await confirmLeaving(user);

      expect(await screen.findByText(LEFT)).toBeVisible();
      expect(screen.getByRole('button', { name: 'Assumir grupo' })).toBeVisible();
      expect(screen.getByRole('button', { name: 'Editar grupo' })).toBeVisible();
    },
  );

  it('drops the note at the next save of the list', async () => {
    mockSave();
    const staff: CurrentUser = {
      ...managementUser,
      id: caioLead.userId,
      roles: ['management', 'coach'],
    };
    const { user } = await saveWithoutCaio(staff);
    await confirmLeaving(user);
    await screen.findByText(LEFT);

    await user.click(await screen.findByRole('button', { name: 'Remover Bia Auxiliar' }));
    await user.click(screen.getByRole('button', { name: 'Salvar treinadores' }));

    await waitFor(() => expect(screen.queryByText(LEFT)).not.toBeInTheDocument());
  });

  it('asks nothing when removing someone else', async () => {
    const writes = mockSave({ body: { ...sub14, coaches: [caioLead] } });
    openGroup(coachUser, sub14);
    const { user } = await openCoachesTab();

    await user.click(screen.getByRole('button', { name: 'Remover Bia Auxiliar' }));
    await user.click(screen.getByRole('button', { name: 'Salvar treinadores' }));

    await waitFor(() => expect(writes).toHaveLength(1));
    expect(confirmation()).not.toBeInTheDocument();
    expect(screen.queryByText(LEFT)).not.toBeInTheDocument();
  });
});
