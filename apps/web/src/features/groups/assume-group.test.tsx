import {
  getApiAssignmentsWeekQueryKey,
  getApiAthletesQueryKey,
  type CurrentUser,
  type Group,
} from '@escolinha/api-client';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { adminUser, coachUser } from '@/test/api-mocks';
import { server } from '@/test/msw-server';
import { inToasts } from '@/test/render-routes';
import {
  ana,
  caioLead,
  deferred,
  exCoach,
  managementUser,
  mockGroupWrite,
  outsiderCoachUser,
  retired,
  sub14,
} from './test-fixtures';
import { openGroup, useFixedToday } from './test-helpers';

useFixedToday();

const assume = () => screen.queryByRole('button', { name: 'Assumir grupo' });
const outsider = { ...exCoach, coachId: 'coach-otavio', userId: outsiderCoachUser.id };
const assumed: Group = {
  ...sub14,
  coaches: [...sub14.coaches, { ...outsider, name: 'Otávio Treinador', active: true }],
};

async function open(user: CurrentUser, group: Group = sub14) {
  const rendered = openGroup(user, group, { today: [ana] });
  await screen.findByRole('table', { name: 'Atletas do grupo' });
  return rendered;
}

describe('who is offered "Assumir grupo"', () => {
  it('offers it to a coach who is not on the group', async () => {
    await open(outsiderCoachUser);

    expect(assume()).toBeVisible();
  });

  it('offers it to management who also coach and are not on the group', async () => {
    await open({ ...managementUser, roles: ['management', 'coach'] });

    expect(assume()).toBeVisible();
  });

  it.each([
    ['a coach already on the group', coachUser, sub14],
    ['management without the coach role', managementUser, sub14],
    ['an admin without the coach role', adminUser, sub14],
  ])('hides it from %s', async (_, user, group) => {
    await open(user, group);

    expect(assume()).not.toBeInTheDocument();
  });

  it('hides it on a deactivated group', async () => {
    await open(outsiderCoachUser, { ...retired, coaches: [{ ...caioLead }] });

    expect(assume()).not.toBeInTheDocument();
  });
});

describe('assuming a group', () => {
  it('posts to the assume route, after which the coach manages the group', async () => {
    await open(outsiderCoachUser);
    let current = sub14;
    server.use(http.get('*/api/groups/g-sub14', () => HttpResponse.json(current)));
    const writes = mockGroupWrite('post', '/g-sub14/assume', {
      status: 200,
      body: assumed,
      onSuccess: () => {
        current = assumed;
      },
    });
    expect(screen.queryByRole('button', { name: 'Editar grupo' })).not.toBeInTheDocument();

    await userEvent.setup().click(screen.getByRole('button', { name: 'Assumir grupo' }));

    expect(await screen.findByRole('button', { name: 'Editar grupo' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Desativar grupo' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Adicionar atletas' })).toBeVisible();
    expect(await inToasts().findByRole('status')).toHaveTextContent(
      'Você agora é treinador(a) deste grupo.',
    );
    await waitFor(() => expect(assume()).not.toBeInTheDocument());
    expect(writes).toHaveLength(1);
  });

  it('drops the button and shows the controls with the note before the group is read again (DEV-185)', async () => {
    await open(outsiderCoachUser);
    const reread = deferred();
    server.use(
      http.get('*/api/groups/g-sub14', async () => {
        await reread.promise;
        return HttpResponse.json(assumed);
      }),
    );
    mockGroupWrite('post', '/g-sub14/assume', { status: 200, body: assumed });

    await userEvent.setup().click(screen.getByRole('button', { name: 'Assumir grupo' }));

    expect(await inToasts().findByRole('status')).toHaveTextContent(
      'Você agora é treinador(a) deste grupo.',
    );
    expect(assume()).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Assumindo…' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Editar grupo' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Adicionar atletas' })).toBeVisible();
    reread.release();
  });

  it('marks "Atletas" and "Minha semana" to be read again (DEV-185)', async () => {
    const { queryClient } = await open(outsiderCoachUser);
    const keys = [getApiAthletesQueryKey(), getApiAssignmentsWeekQueryKey()];
    for (const key of keys) queryClient.setQueryData(key, {});
    mockGroupWrite('post', '/g-sub14/assume', { status: 200, body: assumed });

    await userEvent.setup().click(screen.getByRole('button', { name: 'Assumir grupo' }));

    await waitFor(() => {
      for (const key of keys) expect(queryClient.getQueryState(key)?.isInvalidated).toBe(true);
    });
  });

  it.each([
    [
      'coach_profile_missing',
      'Seu perfil de treinador(a) não foi encontrado. Peça à coordenação para revisar seu acesso.',
    ],
    [
      'group_inactive',
      'Este grupo está desativado. Reative o grupo para fazer alterações (resposta da API).',
    ],
  ])('shows the API message for %s', async (code, message) => {
    await open(outsiderCoachUser);
    mockGroupWrite('post', '/g-sub14/assume', { status: 409, code, message });

    await userEvent.setup().click(screen.getByRole('button', { name: 'Assumir grupo' }));

    expect(await inToasts().findByRole('alert')).toHaveTextContent(message);
  });

  it('keeps the message when the reload shows the group was deactivated', async () => {
    await open(outsiderCoachUser);
    let current = sub14;
    server.use(http.get('*/api/groups/g-sub14', () => HttpResponse.json(current)));
    mockGroupWrite('post', '/g-sub14/assume', {
      status: 409,
      code: 'group_inactive',
      message: 'Este grupo está desativado.',
    });
    current = { ...sub14, active: false };

    await userEvent.setup().click(screen.getByRole('button', { name: 'Assumir grupo' }));

    await waitFor(() => expect(assume()).not.toBeInTheDocument());
    expect(await inToasts().findByRole('alert')).toHaveTextContent('Este grupo está desativado.');
  });

  it('never shows raw server text for an unexpected failure', async () => {
    await open(outsiderCoachUser);
    mockGroupWrite('post', '/g-sub14/assume', {
      status: 500,
      code: 'internal_error',
      message: 'boom',
    });

    await userEvent.setup().click(screen.getByRole('button', { name: 'Assumir grupo' }));

    expect(await inToasts().findByRole('alert')).toHaveTextContent(
      'Não foi possível concluir a ação. Tente novamente.',
    );
  });
});
