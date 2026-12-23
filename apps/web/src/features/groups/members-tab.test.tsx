import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { coachUser } from '@/test/api-mocks';
import {
  ana,
  bruno,
  carla,
  CATEGORY,
  deferred,
  LEVEL,
  managementUser,
  member,
  mockGroupWrite,
  MODALITY,
  outsiderCoachUser,
  retired,
  pickerItem,
  sub14,
} from './test-fixtures';
import { openGroup, TODAY, useFixedToday } from './test-helpers';
import { pick } from '@/test/select';
import { dayName, enabledRange, shown } from '@/test/date-field';

useFixedToday();

async function rosterItem(name: string) {
  const list = await screen.findByRole('table', { name: 'Atletas do grupo' });
  return within(list).findByRole('row', { name });
}

describe('roster today', () => {
  it('lists who is in the group today with the date they joined', async () => {
    openGroup(managementUser, sub14, { today: [ana, bruno] });
    const item = await rosterItem('Ana Lima');
    expect(within(item).getByText(/Sub-14/)).toBeVisible();
    expect(within(item).getByText(/Iniciante/)).toBeVisible();
    expect(within(item).getByText('Desde 05/10/2026')).toBeVisible();
    // An athlete on leave is flagged in words.
    expect(within(await rosterItem('Bruno Souza')).getByText('Afastado')).toBeVisible();
  });

  it('shows the empty state with the action to add athletes', async () => {
    openGroup(managementUser, sub14, { today: [] });
    expect(await screen.findByText('Nenhum atleta no grupo hoje.')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Adicionar atletas' })).toBeVisible();
  });
});

describe('links from the roster to the athlete profile', () => {
  const gone = member({ athleteId: 'athlete-gone', fullName: 'Ivo Ramos', status: 'inactive' });

  async function expectLink(name: string, athleteId: string) {
    const link = within(await rosterItem(name)).getByRole('link', { name });
    expect(link).toHaveAttribute('href', `/atletas/${athleteId}`);
  }

  async function expectNoLink(name: string) {
    expect(within(await rosterItem(name)).queryByRole('link')).not.toBeInTheDocument();
  }

  it('links every name for management, the inactive athlete included', async () => {
    openGroup(managementUser, sub14, { today: [ana, gone] });
    await expectLink('Ana Lima', 'athlete-ana');
    await expectLink('Ivo Ramos', 'athlete-gone');
  });

  it('links a coach of the group to its current athletes, but not to an inactive one', async () => {
    openGroup(coachUser, sub14, { today: [ana, bruno, gone] });
    await expectLink('Ana Lima', 'athlete-ana');
    await expectLink('Bruno Souza', 'athlete-bruno');
    await expectNoLink('Ivo Ramos');
  });

  it('does not link a coach to a stay that ended', async () => {
    openGroup(coachUser, sub14, { today: [ana], history: [ana, carla] });
    await rosterItem('Ana Lima');
    await userEvent.setup().click(screen.getByRole('button', { name: 'Ver histórico' }));
    await expectNoLink('Carla Dias');
    await expectLink('Ana Lima', 'athlete-ana');
  });

  it('does not link a coach who is not on the group', async () => {
    openGroup(outsiderCoachUser, sub14, { today: [ana] });
    await expectNoLink('Ana Lima');
  });

  it('does not link a coach on a deactivated group', async () => {
    openGroup(coachUser, retired, { today: [ana] });
    await expectNoLink('Ana Lima');
  });
});

describe('"Ver histórico"', () => {
  it('asks for every stay and shows when each one started and ended', async () => {
    const { calls } = openGroup(managementUser, sub14, {
      today: [ana],
      history: [ana, carla],
    });
    await rosterItem('Ana Lima');
    expect(calls.members.at(-1)?.url.searchParams.get('history')).toBeNull();
    const toggle = screen.getByRole('button', { name: 'Ver histórico' });
    expect(toggle).toHaveAttribute('aria-pressed', 'false');

    await userEvent.setup().click(toggle);
    const closed = await rosterItem('Carla Dias');
    await waitFor(() => expect(calls.members.at(-1)?.url.searchParams.get('history')).toBe('true'));
    expect(within(closed).getByText('01/08/2026 a 15/09/2026')).toBeVisible();
    expect(within(await rosterItem('Ana Lima')).getByText('Desde 05/10/2026')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Ver histórico' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  it('offers no "Remover" on a stay that already ended', async () => {
    openGroup(managementUser, sub14, { today: [ana], history: [ana, carla] });
    await rosterItem('Ana Lima');
    await userEvent.setup().click(screen.getByRole('button', { name: 'Ver histórico' }));
    const closed = await rosterItem('Carla Dias');
    expect(within(closed).queryByRole('button')).not.toBeInTheDocument();
    expect(
      within(await rosterItem('Ana Lima')).getByRole('button', { name: 'Remover Ana Lima' }),
    ).toBeVisible();
  });
});

describe('adding athletes through the picker', () => {
  async function openAddDialog() {
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Adicionar atletas' }));
    return { user, dialog: await screen.findByRole('dialog', { name: 'Adicionar atletas' }) };
  }

  const picker = [
    pickerItem('athlete-ana', 'Ana Lima'),
    pickerItem('athlete-bruno', 'Bruno Souza'),
    pickerItem('athlete-davi', 'Davi Rocha'),
  ];

  it('lists the athletes that GET /athletes/picker returns', async () => {
    const { calls } = openGroup(managementUser, sub14, { today: [], picker });
    const { dialog } = await openAddDialog();
    const ana = await within(dialog).findByRole('checkbox', { name: /Ana Lima/ });
    expect(ana).not.toBeChecked();
    expect(within(dialog).getByRole('checkbox', { name: /Davi Rocha/ })).toBeVisible();
    expect(within(dialog).getAllByText(/Sub-14/).length).toBeGreaterThan(0);
    expect(calls.picker[0]?.url.pathname).toBe('/api/athletes/picker');
  });

  it('does not call the picker until the dialog opens', async () => {
    const { calls } = openGroup(managementUser, sub14, { today: [], picker });
    await screen.findByRole('button', { name: 'Adicionar atletas' });
    expect(calls.picker).toHaveLength(0);
  });

  it('searches and filters on the server', async () => {
    const { calls } = openGroup(managementUser, sub14, { today: [], picker });
    const { user, dialog } = await openAddDialog();
    await within(dialog).findByRole('checkbox', { name: /Ana Lima/ });

    await user.type(within(dialog).getByLabelText('Buscar por nome'), 'dav');
    await waitFor(() => expect(calls.picker.at(-1)?.url.searchParams.get('search')).toBe('dav'));
    await pick(user, await within(dialog).findByLabelText('Categoria'), 'Sub-14');
    await waitFor(() =>
      expect(calls.picker.at(-1)?.url.searchParams.get('categoryId')).toBe(CATEGORY.sub14),
    );
    await pick(user, within(dialog).getByLabelText('Nível'), 'Iniciante');
    await waitFor(() =>
      expect(calls.picker.at(-1)?.url.searchParams.get('technicalLevelId')).toBe(LEVEL.beginner),
    );
    await pick(user, within(dialog).getByLabelText('Modalidade'), 'Corridas');
    await waitFor(() =>
      expect(calls.picker.at(-1)?.url.searchParams.get('modalityId')).toBe(MODALITY.running),
    );
  });

  it('adds two athletes and shows the outcome of each, one already in the group', async () => {
    const { calls } = openGroup(managementUser, sub14, { today: [ana], picker });
    const writes = mockGroupWrite('post', '/g-sub14/members', {
      status: 200,
      body: {
        results: [
          { athleteId: 'athlete-ana', result: 'already_member' },
          { athleteId: 'athlete-davi', result: 'added' },
        ],
      },
    });
    const { user, dialog } = await openAddDialog();
    await user.click(await within(dialog).findByRole('checkbox', { name: /Ana Lima/ }));
    await user.click(within(dialog).getByRole('checkbox', { name: /Davi Rocha/ }));
    await user.click(within(dialog).getByRole('button', { name: 'Adicionar 2 atletas' }));

    const result = await within(dialog).findByRole('list', { name: 'Resultado' });
    expect(within(result).getByRole('listitem', { name: 'Ana Lima' })).toHaveTextContent(
      'Já está no grupo',
    );
    expect(within(result).getByRole('listitem', { name: 'Davi Rocha' })).toHaveTextContent(
      'Adicionado ao grupo',
    );
    // No date picked: the API defaults to today in Rio Verde.
    expect(writes[0]?.body).toEqual({ athleteIds: ['athlete-ana', 'athlete-davi'] });
    // The roster behind the dialog reloads.
    await waitFor(() => expect(calls.members.length).toBeGreaterThan(1));

    await user.click(within(dialog).getByRole('button', { name: 'Concluir' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('explains every other outcome in Portuguese', async () => {
    openGroup(managementUser, sub14, { today: [], picker });
    mockGroupWrite('post', '/g-sub14/members', {
      status: 200,
      body: {
        results: [
          { athleteId: 'athlete-ana', result: 'athlete_inactive' },
          { athleteId: 'athlete-bruno', result: 'athlete_not_found' },
          { athleteId: 'athlete-davi', result: 'overlaps_history' },
        ],
      },
    });
    const { user, dialog } = await openAddDialog();
    for (const name of [/Ana Lima/, /Bruno Souza/, /Davi Rocha/]) {
      await user.click(await within(dialog).findByRole('checkbox', { name }));
    }
    await user.click(within(dialog).getByRole('button', { name: 'Adicionar 3 atletas' }));
    const result = await within(dialog).findByRole('list', { name: 'Resultado' });
    expect(within(result).getByRole('listitem', { name: 'Ana Lima' })).toHaveTextContent(
      'Atleta inativo: não pode entrar no grupo',
    );
    expect(within(result).getByRole('listitem', { name: 'Bruno Souza' })).toHaveTextContent(
      'Atleta não encontrado',
    );
    expect(within(result).getByRole('listitem', { name: 'Davi Rocha' })).toHaveTextContent(
      'Já esteve no grupo nesse período: confira o histórico',
    );
  });

  it('sends the entry date when one is chosen, never in the future', async () => {
    openGroup(managementUser, sub14, { today: [], picker });
    const writes = mockGroupWrite('post', '/g-sub14/members', {
      status: 200,
      body: { results: [{ athleteId: 'athlete-ana', result: 'added' }] },
    });
    const { user, dialog } = await openAddDialog();
    const date = within(dialog).getByLabelText('Data de entrada (opcional)');
    expect((await enabledRange(user, date))[1]).toBe(dayName(TODAY));
    fireEvent.change(date, { target: { value: '2026-11-20' } });
    await user.click(await within(dialog).findByRole('checkbox', { name: /Ana Lima/ }));
    await user.click(within(dialog).getByRole('button', { name: 'Adicionar 1 atleta' }));
    await within(dialog).findByRole('list', { name: 'Resultado' });
    expect(writes[0]?.body).toEqual({ athleteIds: ['athlete-ana'], joinedAt: '2026-11-20' });
  });

  it('keeps the button off until someone is picked', async () => {
    openGroup(managementUser, sub14, { today: [], picker });
    const { dialog } = await openAddDialog();
    await within(dialog).findByRole('checkbox', { name: /Ana Lima/ });
    expect(within(dialog).getByRole('button', { name: 'Adicionar atletas' })).toBeDisabled();
  });

  it('shows the empty state of the picker', async () => {
    openGroup(managementUser, sub14, { today: [], picker: [] });
    const { dialog } = await openAddDialog();
    expect(await within(dialog).findByText('Nenhum atleta encontrado.')).toBeVisible();
  });

  it('shows the API refusal for a deactivated group in Portuguese', async () => {
    openGroup(managementUser, sub14, { today: [], picker });
    mockGroupWrite('post', '/g-sub14/members', {
      status: 409,
      code: 'group_inactive',
      message: 'other text',
    });
    const { user, dialog } = await openAddDialog();
    await user.click(await within(dialog).findByRole('checkbox', { name: /Ana Lima/ }));
    await user.click(within(dialog).getByRole('button', { name: 'Adicionar 1 atleta' }));
    expect(
      await within(dialog).findByText(
        'Este grupo está desativado. Reative o grupo para fazer alterações.',
      ),
    ).toBeVisible();
  });

  it('works for a coach who coaches the group', async () => {
    openGroup(coachUser, sub14, { today: [], picker });
    const { dialog } = await openAddDialog();
    expect(await within(dialog).findByRole('checkbox', { name: /Ana Lima/ })).toBeVisible();
  });
});

describe('leaving the group', () => {
  async function openLeaveDialog(name: string) {
    const user = userEvent.setup();
    const item = await rosterItem(name);
    await user.click(within(item).getByRole('button', { name: `Remover ${name}` }));
    return {
      user,
      dialog: await screen.findByRole('dialog', { name: `Remover ${name} de Sub-14 manhã?` }),
    };
  }

  it('asks for the date, today by default, and sends it', async () => {
    const { calls } = openGroup(managementUser, sub14, { today: [ana] });
    const writes = mockGroupWrite('post', '/g-sub14/members/athlete-ana/leave', {
      status: 200,
      body: { athleteId: 'athlete-ana', joinedAt: '2026-10-05', leftAt: TODAY },
    });
    const { user, dialog } = await openLeaveDialog('Ana Lima');
    const date = within(dialog).getByLabelText('Data de saída');
    expect(date).toHaveValue(shown(TODAY));
    expect(await enabledRange(user, date)).toEqual([
      dayName(TODAY.slice(0, 8) + '01'),
      dayName(TODAY),
    ]);
    expect(writes).toHaveLength(0);

    fireEvent.change(date, { target: { value: '2026-11-25' } });
    await user.click(within(dialog).getByRole('button', { name: 'Remover' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(writes[0]?.body).toEqual({ leftAt: '2026-11-25' });
    await waitFor(() => expect(calls.members.length).toBeGreaterThan(1));
  });

  it('warns that removing on the day of the entry undoes it', async () => {
    openGroup(managementUser, sub14, {
      today: [member({ athleteId: 'athlete-eva', fullName: 'Eva Alves', joinedAt: TODAY })],
    });
    const { dialog } = await openLeaveDialog('Eva Alves');
    expect(
      within(dialog).getByText(
        'Remover no mesmo dia da entrada desfaz a entrada: ela não fica no histórico.',
      ),
    ).toBeVisible();
  });

  it('does not warn when the athlete joined on an earlier day', async () => {
    openGroup(managementUser, sub14, { today: [ana] });
    const { dialog } = await openLeaveDialog('Ana Lima');
    expect(within(dialog).queryByText(/desfaz a entrada/)).not.toBeInTheDocument();
  });

  it('explains an invalid leaving date in Portuguese', async () => {
    openGroup(managementUser, sub14, { today: [ana] });
    mockGroupWrite('post', '/g-sub14/members/athlete-ana/leave', {
      status: 400,
      code: 'invalid_left_date',
      message: 'other text',
    });
    const { user, dialog } = await openLeaveDialog('Ana Lima');
    await user.click(within(dialog).getByRole('button', { name: 'Remover' }));
    expect(
      await within(dialog).findByText(
        'A data de saída não pode ser antes da entrada do atleta no grupo.',
      ),
    ).toBeVisible();
  });

  it('explains an athlete who is no longer in the group', async () => {
    openGroup(managementUser, sub14, { today: [ana] });
    mockGroupWrite('post', '/g-sub14/members/athlete-ana/leave', {
      status: 404,
      code: 'member_not_found',
      message: 'other text',
    });
    const { user, dialog } = await openLeaveDialog('Ana Lima');
    await user.click(within(dialog).getByRole('button', { name: 'Remover' }));
    expect(
      await within(dialog).findByText('Este atleta não está mais no grupo. Atualize a lista.'),
    ).toBeVisible();
  });

  it('closes without sending anything on "Cancelar"', async () => {
    openGroup(managementUser, sub14, { today: [ana] });
    const writes = mockGroupWrite('post', '/g-sub14/members/athlete-ana/leave', {
      status: 200,
      body: {},
    });
    const { user, dialog } = await openLeaveDialog('Ana Lima');
    await user.click(within(dialog).getByRole('button', { name: 'Cancelar' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(writes).toHaveLength(0);
  });
});

describe('closing a dialog while it saves', () => {
  async function addAndClose(close: 'Cancelar' | 'Escape') {
    const today = [ana];
    openGroup(managementUser, sub14, { today, picker: [pickerItem('athlete-davi', 'Davi Rocha')] });
    const answer = deferred();
    const writes = mockGroupWrite('post', '/g-sub14/members', {
      status: 200,
      body: { results: [{ athleteId: 'athlete-davi', result: 'added' }] },
      hold: answer.promise,
      onSuccess: () => {
        today.push(member({ athleteId: 'athlete-davi', fullName: 'Davi Rocha' }));
      },
    });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Adicionar atletas' }));
    const dialog = await screen.findByRole('dialog', { name: 'Adicionar atletas' });
    await user.click(await within(dialog).findByRole('checkbox', { name: /Davi Rocha/ }));
    await user.click(within(dialog).getByRole('button', { name: 'Adicionar 1 atleta' }));
    await waitFor(() => expect(writes).toHaveLength(1));
    if (close === 'Escape') await user.keyboard('{Escape}');
    else await user.click(within(dialog).getByRole('button', { name: 'Cancelar' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    answer.release();
  }

  it.each(['Cancelar', 'Escape'] as const)(
    'shows the athlete added after "%s" was used while adding',
    async (close) => {
      await addAndClose(close);
      expect(await rosterItem('Davi Rocha')).toBeVisible();
      // The outcome list belonged to the dialog that was left.
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    },
  );

  it('drops the athlete removed after "Cancelar" was used while removing', async () => {
    const today = [ana, bruno];
    openGroup(managementUser, sub14, { today });
    const answer = deferred();
    const writes = mockGroupWrite('post', '/g-sub14/members/athlete-ana/leave', {
      status: 200,
      body: { athleteId: 'athlete-ana', joinedAt: '2026-10-05', leftAt: TODAY },
      hold: answer.promise,
      onSuccess: () => {
        today.splice(0, today.length, bruno);
      },
    });
    const user = userEvent.setup();
    await user.click(
      within(await rosterItem('Ana Lima')).getByRole('button', { name: 'Remover Ana Lima' }),
    );
    const dialog = await screen.findByRole('dialog', { name: 'Remover Ana Lima de Sub-14 manhã?' });
    await user.click(within(dialog).getByRole('button', { name: 'Remover' }));
    await waitFor(() => expect(writes).toHaveLength(1));
    await user.click(within(dialog).getByRole('button', { name: 'Cancelar' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    answer.release();

    await waitFor(() =>
      expect(screen.queryByRole('row', { name: 'Ana Lima' })).not.toBeInTheDocument(),
    );
    expect(await rosterItem('Bruno Souza')).toBeVisible();
  });
});

describe('a leave date after today (DEV-182)', () => {
  it('explains the refusal', async () => {
    openGroup(managementUser, sub14, { today: [ana] });
    mockGroupWrite('post', '/g-sub14/members/athlete-ana/leave', {
      status: 400,
      code: 'left_in_future',
      message: 'other text',
    });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Remover Ana Lima' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Remover' }));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'A data de saída não pode estar no futuro.',
    );
  });
});
