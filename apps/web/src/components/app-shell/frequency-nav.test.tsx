import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { guardianUser, managementUser, selfUser } from '@/features/athletes/test-fixtures';
import {
  justification,
  mockQueue,
  useFixedToday,
} from '@/features/attendance/justification-fixtures';
import { weekAssignment, weekPayload, mockWeek } from '@/features/trainings/assignment-fixtures';
import { coachUser, mockSession } from '@/test/api-mocks';
import { server } from '@/test/msw-server';
import { renderRoutes } from '@/test/render-routes';

useFixedToday();

const decidable = (id: string, canDecide = true) =>
  justification({ id, canDecide, athlete: { id: `athlete-${id}`, fullName: `Atleta ${id}` } });

const navigation = () => screen.getAllByRole('navigation', { name: 'Navegação principal' });

describe('the "Frequência" menu entry', () => {
  it.each([
    ['a coach', coachUser],
    ['management', managementUser],
  ])('links %s to /frequencia', async (_, user) => {
    mockSession(user);
    renderRoutes('/minha-conta');

    const links = await screen.findAllByRole('link', { name: 'Frequência' });
    expect(links[0]).toHaveAttribute('href', '/frequencia');
  });

  it.each([
    ['a guardian', guardianUser],
    ['an athlete', selfUser],
  ])('is hidden from %s, who never asks for the queue', async (_, user) => {
    mockSession(user);
    const queue = mockQueue(() => [decidable('one')]);
    renderRoutes('/minha-conta');

    expect(await screen.findByText(user.fullName)).toBeInTheDocument();
    await screen.findByRole('heading', { level: 1 });
    expect(screen.queryByRole('link', { name: /^Frequência/ })).not.toBeInTheDocument();
    expect(queue.count).toBe(0);
  });

  it('counts only the pending justifications the user can decide', async () => {
    mockSession(managementUser);
    mockQueue(() => [decidable('one'), decidable('two'), decidable('three', false)]);
    renderRoutes('/minha-conta');

    // Management has it in the sidebar and behind "Mais"; the bottom bar shows the count there.
    expect(
      await screen.findByRole('link', { name: 'Frequência 2 justificativas pendentes' }),
    ).toHaveAttribute('href', '/frequencia');
    const bottom = navigation()[1]!;
    expect(
      within(bottom).getByRole('button', { name: 'Mais 2 justificativas pendentes' }),
    ).toBeVisible();
  });

  it('shows no badge when there is nothing to decide', async () => {
    mockSession(managementUser);
    const queue = mockQueue(() => [decidable('three', false)]);
    renderRoutes('/minha-conta');

    await waitFor(() => expect(queue.count).toBe(1));
    expect(await screen.findByRole('link', { name: 'Frequência' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Mais' })).toBeVisible();
  });

  it('adds up the counts behind "Mais"', async () => {
    mockSession(managementUser);
    mockWeek(() => weekPayload([weekAssignment({ unreadComments: 1 })]));
    mockQueue(() => [decidable('one')]);
    renderRoutes('/minha-conta');

    expect(
      await screen.findByRole('button', {
        name: 'Mais 1 comentário novo, 1 justificativa pendente',
      }),
    ).toHaveTextContent('2');
  });

  it('keeps "Minha semana" in the bottom bar of a coach, with "Frequência" behind "Mais"', async () => {
    mockSession(coachUser);
    mockQueue(() => [decidable('one')]);
    const user = userEvent.setup();
    renderRoutes('/minha-conta');
    const bottom = (await screen.findAllByRole('navigation', { name: 'Navegação principal' }))[1]!;
    const more = await within(bottom).findByRole('button', {
      name: 'Mais 1 justificativa pendente',
    });
    expect(
      within(bottom)
        .getAllByRole('link')
        .map((link) => link.textContent),
    ).toEqual(['Início', 'Atletas', 'Treinos', 'Minha semana']);

    await user.click(more);

    const menu = screen.getByRole('navigation', { name: 'Mais opções' });
    expect(
      within(menu).getByRole('link', { name: 'Frequência 1 justificativa pendente' }),
    ).toBeVisible();
    expect(within(menu).getByRole('link', { name: 'Grupos' })).toBeVisible();
  });

  it('drops the count as soon as a justification is decided on the tab', async () => {
    mockSession(managementUser);
    const pending = new Set(['one', 'two']);
    mockQueue(() => [...pending].map((id) => decidable(id)));
    server.use(
      http.post('*/api/attendance/justifications/:id/decision', ({ params }) => {
        pending.delete(String(params.id));
        return HttpResponse.json(decidable(String(params.id)));
      }),
    );
    const user = userEvent.setup();
    renderRoutes('/frequencia?aba=justificativas');
    await screen.findByRole('link', { name: 'Frequência 2 justificativas pendentes' });
    expect(
      screen.getByRole('tab', { name: 'Justificativas 2 justificativas pendentes' }),
    ).toBeVisible();

    const item = await screen.findByRole('listitem', { name: 'Atleta one' });
    await user.click(within(item).getByRole('button', { name: /^Aceitar/ }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Aceitar' }));

    expect(
      await screen.findByRole('link', { name: 'Frequência 1 justificativa pendente' }),
    ).toBeVisible();
  });
});
