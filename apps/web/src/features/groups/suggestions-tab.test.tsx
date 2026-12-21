import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { server } from '@/test/msw-server';
import { inToasts } from '@/test/render-routes';
import { errorBody } from '@/test/api-mocks';
import {
  ana,
  deferred,
  managementUser,
  mockGroupWrite,
  mockSuggestions,
  outsiderCoachUser,
  sub14,
} from './test-fixtures';
import { openGroup, useFixedToday } from './test-helpers';

useFixedToday();

async function openSuggestions() {
  const user = userEvent.setup();
  await user.click(await screen.findByRole('tab', { name: 'Sugestões' }));
  return user;
}

describe('suggestions tab', () => {
  it('lists the suggested athletes with their category and level', async () => {
    openGroup(managementUser, sub14);
    mockSuggestions('g-sub14', [{ id: 'athlete-ana', name: 'Ana Lima' }]);
    await openSuggestions();
    const item = await screen.findByRole('listitem', { name: 'Ana Lima' });
    expect(within(item).getByText(/Sub-14/)).toBeVisible();
    expect(within(item).getByText(/Iniciante/)).toBeVisible();
  });

  it('adds an athlete with one tap and shows the outcome', async () => {
    openGroup(managementUser, sub14);
    // Once she is in, the API no longer suggests her.
    let suggested = [{ id: 'athlete-ana', name: 'Ana Lima' }];
    server.use(
      http.get('*/api/groups/g-sub14/suggestions', () =>
        HttpResponse.json({
          athletes: suggested.map(({ id, name }) => ({
            athleteId: id,
            fullName: name,
            category: null,
            technicalLevel: null,
          })),
        }),
      ),
    );
    const writes = mockGroupWrite('post', '/g-sub14/members', {
      status: 200,
      body: { results: [{ athleteId: 'athlete-ana', result: 'added' }] },
    });
    const user = await openSuggestions();
    const button = await screen.findByRole('button', { name: 'Adicionar Ana Lima' });
    suggested = [];
    await user.click(button);
    expect(await inToasts().findByText('Ana Lima: adicionado ao grupo.')).toBeVisible();
    expect(writes[0]?.body).toEqual({ athleteIds: ['athlete-ana'] });
    expect(await screen.findByText('Nenhuma sugestão por enquanto.')).toBeVisible();
  });

  it('says when the athlete was already in the group', async () => {
    openGroup(managementUser, sub14);
    mockSuggestions('g-sub14', [{ id: 'athlete-ana', name: 'Ana Lima' }]);
    mockGroupWrite('post', '/g-sub14/members', {
      status: 200,
      body: { results: [{ athleteId: 'athlete-ana', result: 'already_member' }] },
    });
    const user = await openSuggestions();
    await user.click(await screen.findByRole('button', { name: 'Adicionar Ana Lima' }));
    expect(await inToasts().findByText('Ana Lima: já está no grupo.')).toBeVisible();
  });

  it('shows the API refusal in Portuguese', async () => {
    openGroup(managementUser, sub14);
    mockSuggestions('g-sub14', [{ id: 'athlete-ana', name: 'Ana Lima' }]);
    mockGroupWrite('post', '/g-sub14/members', {
      status: 409,
      code: 'group_inactive',
      message: 'other text',
    });
    const user = await openSuggestions();
    await user.click(await screen.findByRole('button', { name: 'Adicionar Ana Lima' }));
    expect(
      await inToasts().findByText(
        'Este grupo está desativado. Reative o grupo para fazer alterações.',
      ),
    ).toBeVisible();
  });

  it('shows the empty state', async () => {
    openGroup(managementUser, sub14);
    mockSuggestions('g-sub14', []);
    await openSuggestions();
    expect(await screen.findByText('Nenhuma sugestão por enquanto.')).toBeVisible();
  });

  it('shows an error with a retry', async () => {
    openGroup(managementUser, sub14);
    let fail = true;
    server.use(
      http.get('*/api/groups/g-sub14/suggestions', () =>
        fail
          ? HttpResponse.json(errorBody('internal_error', 'Erro interno.'), { status: 500 })
          : HttpResponse.json({ athletes: [] }),
      ),
    );
    const user = await openSuggestions();
    expect(await screen.findByText('Não foi possível carregar as sugestões.')).toBeVisible();
    fail = false;
    await user.click(screen.getByRole('button', { name: 'Tentar novamente' }));
    expect(await screen.findByText('Nenhuma sugestão por enquanto.')).toBeVisible();
  });

  it('only lets people who manage the roster add', async () => {
    openGroup(outsiderCoachUser, sub14);
    mockSuggestions('g-sub14', [{ id: 'athlete-ana', name: 'Ana Lima' }]);
    await openSuggestions();
    expect(await screen.findByRole('listitem', { name: 'Ana Lima' })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Adicionar Ana Lima' })).not.toBeInTheDocument();
  });
});

describe('leaving the suggestions tab while adding', () => {
  it('shows the athlete on the roster once the add is done', async () => {
    const today: (typeof ana)[] = [];
    const { calls } = openGroup(managementUser, sub14, { today });
    mockSuggestions('g-sub14', [{ id: 'athlete-ana', name: 'Ana Lima' }]);
    const answer = deferred();
    const writes = mockGroupWrite('post', '/g-sub14/members', {
      status: 200,
      body: { results: [{ athleteId: 'athlete-ana', result: 'added' }] },
      hold: answer.promise,
      onSuccess: () => {
        today.push(ana);
      },
    });
    const user = await openSuggestions();
    await user.click(await screen.findByRole('button', { name: 'Adicionar Ana Lima' }));
    await waitFor(() => expect(writes).toHaveLength(1));
    const before = calls.members.length;
    await user.click(screen.getByRole('tab', { name: 'Atletas' }));
    // The roster is read again on the way back, still without her.
    await waitFor(() => expect(calls.members.length).toBeGreaterThan(before));
    expect(await screen.findByText('Nenhum atleta no grupo hoje.')).toBeVisible();
    answer.release();

    const list = await screen.findByRole('list', { name: 'Atletas do grupo' });
    expect(within(list).getByRole('listitem', { name: 'Ana Lima' })).toBeVisible();
  });
});
