import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse } from 'msw';
import { describe, expect, it, vi } from 'vitest';
import { ATHLETE_ID, guardianUser } from '@/features/athletes/test-fixtures';
import { MIDDLE, mockDisciplines, SPRINT } from '@/features/events/result-fixtures';
import { coachUser, errorBody } from '@/test/api-mocks';
import {
  competitionEntry,
  mockMarks,
  mockMarkWrite,
  of,
  openMarks,
  personalEntry,
  trainingEntry,
} from './test-fixtures';
import { inList, pick } from '@/test/select';

const MY_AREA = `/minha-area/${ATHLETE_ID}`;

async function history() {
  const section = await screen.findByRole('region', { name: 'Histórico por prova' });
  const items = await within(section).findAllByRole('listitem');
  return { section, items };
}

async function dialogOf(
  user: ReturnType<typeof userEvent.setup>,
  button: HTMLElement,
  role: 'dialog' | 'alertdialog' = 'dialog',
) {
  await user.click(button);
  return screen.findByRole(role);
}

describe('History per discipline', () => {
  it('asks for the chosen discipline and lists its marks', async () => {
    const user = userEvent.setup();
    const urls = mockMarks({
      marks: () => [
        competitionEntry(),
        competitionEntry({
          discipline: of(MIDDLE),
          resultId: 'r2',
          value: 130000,
          title: 'Estadual',
        }),
      ],
    });
    await openMarks();
    await history();
    await pick(user, screen.getByLabelText('Prova do histórico'), MIDDLE.id);
    expect(await screen.findByText('Competição: Estadual')).toBeVisible();
    expect(urls.some((url) => url.searchParams.get('disciplineId') === MIDDLE.id)).toBe(true);
  });

  it('shows edit and delete only where the API allows', async () => {
    mockMarks({
      marks: () => [
        personalEntry(),
        personalEntry({ personalMarkId: 'staff', enteredAs: 'staff', canEdit: false }),
        competitionEntry(),
        trainingEntry(),
      ],
    });
    await openMarks(guardianUser, MY_AREA);
    const { items } = await history();
    expect(within(items[0]!).getByRole('button', { name: 'Editar' })).toBeVisible();
    expect(within(items[0]!).getByRole('button', { name: 'Excluir' })).toBeVisible();
    expect(items[1]).toHaveTextContent('Lançada pela equipe');
    for (const item of items.slice(1)) {
      expect(within(item).queryByRole('button')).not.toBeInTheDocument();
    }
  });

  it('hides "Adicionar marca" without canAddMark', async () => {
    mockMarks({ canAddMark: false });
    await openMarks();
    await history();
    expect(screen.queryByRole('button', { name: 'Adicionar marca' })).not.toBeInTheDocument();
  });
});

describe('Personal marks', () => {
  const WRITE = '*/api/athletes/:id/personal-marks';

  it('adds a competition mark outside the system', async () => {
    const user = userEvent.setup();
    mockMarks();
    const calls = mockMarkWrite('post', WRITE, () => HttpResponse.json({}, { status: 201 }));
    await openMarks();
    const dialog = await dialogOf(
      user,
      await screen.findByRole('button', { name: 'Adicionar marca' }),
    );
    await pick(user, await within(dialog).findByLabelText('Prova'), SPRINT.id);
    await pick(user, within(dialog).getByLabelText('Tipo'), 'competition');
    await user.type(within(dialog).getByLabelText('Data'), '2026-11-01');
    await user.type(within(dialog).getByLabelText('Marca'), '12,90');
    await pick(user, within(dialog).getByLabelText('Cronometragem'), 'manual');
    await user.type(within(dialog).getByLabelText('Vento (m/s)'), '+1,2');
    await user.type(within(dialog).getByLabelText('Nome da competição'), 'Jogos Escolares');
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));
    await vi.waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]?.body).toEqual({
      disciplineId: SPRINT.id,
      context: 'competition',
      date: '2026-11-01',
      mark: '12,90',
      timing: 'manual',
      wind: '+1,2',
      competitionName: 'Jogos Escolares',
    });
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('requires the discipline, date and mark before sending', async () => {
    const user = userEvent.setup();
    mockMarks();
    const calls = mockMarkWrite('post', WRITE);
    await openMarks();
    const dialog = await dialogOf(
      user,
      await screen.findByRole('button', { name: 'Adicionar marca' }),
    );
    await within(dialog).findByLabelText('Prova');
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));
    expect(within(dialog).getByText('Escolha a prova.')).toBeVisible();
    expect(within(dialog).getByText('Informe a data.')).toBeVisible();
    expect(within(dialog).getByText('Informe a marca.')).toBeVisible();
    expect(calls).toHaveLength(0);
  });

  it.each([
    ['invalid_mark', 'Marca inválida para esta prova.'],
    ['date_in_future', 'A data da marca não pode ser depois de hoje.'],
    ['competition_name_required', 'Informe o nome da competição.'],
    ['discipline_inactive', 'Esta prova está desativada.'],
  ])('shows the message of %s', async (code, message) => {
    const user = userEvent.setup();
    mockMarks();
    mockMarkWrite('post', WRITE, () =>
      HttpResponse.json(errorBody(code, message), { status: 400 }),
    );
    await openMarks();
    const dialog = await dialogOf(
      user,
      await screen.findByRole('button', { name: 'Adicionar marca' }),
    );
    await pick(user, await within(dialog).findByLabelText('Prova'), SPRINT.id);
    await user.type(within(dialog).getByLabelText('Data'), '2026-11-01');
    await user.type(within(dialog).getByLabelText('Marca'), '12,90');
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));
    expect(await within(dialog).findByText(message)).toBeVisible();
  });

  it('sends only what changed', async () => {
    const user = userEvent.setup();
    mockMarks({ marks: () => [personalEntry()] });
    const calls = mockMarkWrite('patch', '*/api/personal-marks/:id', () => HttpResponse.json({}));
    await openMarks();
    const { items } = await history();
    const dialog = await dialogOf(user, within(items[0]!).getByRole('button', { name: 'Editar' }));
    expect(await within(dialog).findByLabelText('Marca')).toHaveValue('13,40');
    await user.clear(within(dialog).getByLabelText('Marca'));
    await user.type(within(dialog).getByLabelText('Marca'), '13,20');
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));
    await vi.waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]?.body).toEqual({ mark: '13,20' });
  });

  it('clears the wind when the new discipline measures none', async () => {
    const user = userEvent.setup();
    mockMarks({ marks: () => [personalEntry()] });
    const calls = mockMarkWrite('patch', '*/api/personal-marks/:id', () => HttpResponse.json({}));
    await openMarks();
    const { items } = await history();
    const dialog = await dialogOf(user, within(items[0]!).getByRole('button', { name: 'Editar' }));
    await pick(user, await within(dialog).findByLabelText('Prova'), MIDDLE.id);
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));
    await vi.waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]?.body).toEqual({ disciplineId: MIDDLE.id, wind: null });
  });

  it('keeps a deactivated discipline that is not in the catalogue', async () => {
    const user = userEvent.setup();
    mockMarks({ marks: () => [personalEntry({ wind: 1.5 })] });
    const calls = mockMarkWrite('patch', '*/api/personal-marks/:id', () => HttpResponse.json({}));
    await openMarks(coachUser);
    mockDisciplines([MIDDLE]);
    const { items } = await history();
    const dialog = await dialogOf(user, within(items[0]!).getByRole('button', { name: 'Editar' }));
    expect(await within(dialog).findByLabelText('Prova')).toHaveValue(SPRINT.id);
    expect(within(dialog).getByLabelText('Vento (m/s)')).toHaveValue('+1,5');
    await user.type(within(dialog).getByLabelText('Observações'), 'ok');
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));
    await vi.waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]?.body).toEqual({ notes: 'ok' });
  });

  it('deletes after confirmation and shows a refusal', async () => {
    const user = userEvent.setup();
    mockMarks({ marks: () => [personalEntry()] });
    const message = 'Esta marca foi lançada pela equipe. Peça a ela para alterar.';
    const calls = mockMarkWrite('delete', '*/api/personal-marks/:id', () =>
      HttpResponse.json(errorBody('mark_staff_entered', message), { status: 403 }),
    );
    await openMarks(guardianUser, MY_AREA);
    const { items } = await history();
    const trigger = within(items[0]!).getByRole('button', { name: 'Excluir' });
    const dialog = await dialogOf(user, trigger, 'alertdialog');
    expect(calls).toHaveLength(0);
    await user.click(within(dialog).getByRole('button', { name: 'Excluir' }));
    expect(await within(dialog).findByText(message)).toBeVisible();
    expect(calls[0]?.url).toContain('/personal-marks/b1000000-0000-4000-8000-000000000001');
  });

  it('clears the competition data when the mark becomes a training one', async () => {
    const user = userEvent.setup();
    mockMarks({
      marks: () => [personalEntry({ origin: 'competition', title: 'Jogos', position: 2 })],
    });
    const calls = mockMarkWrite('patch', '*/api/personal-marks/:id', () => HttpResponse.json({}));
    await openMarks();
    const { items } = await history();
    const dialog = await dialogOf(user, within(items[0]!).getByRole('button', { name: 'Editar' }));
    await pick(user, await within(dialog).findByLabelText('Tipo'), 'training');
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));
    await vi.waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]?.body).toEqual({ context: 'training', competitionName: null, position: null });
  });

  it('does not offer a deactivated discipline to a new mark', async () => {
    const user = userEvent.setup();
    mockMarks();
    await openMarks();
    mockDisciplines([SPRINT, { ...MIDDLE, active: false }]);
    const dialog = await dialogOf(
      user,
      await screen.findByRole('button', { name: 'Adicionar marca' }),
    );
    await inList(user, await within(dialog).findByLabelText('Prova'), async (list) => {
      expect(await within(list).findByRole('option', { name: '100 m' })).toBeInTheDocument();
      expect(within(list).queryByRole('option', { name: '800 m' })).not.toBeInTheDocument();
    });
  });

  it('reads the records and the history again after a write', async () => {
    const user = userEvent.setup();
    const urls = mockMarks({ marks: () => [personalEntry()] });
    mockMarkWrite('delete', '*/api/personal-marks/:id');
    await openMarks();
    const { items } = await history();
    const trigger = within(items[0]!).getByRole('button', { name: 'Excluir' });
    const dialog = await dialogOf(user, trigger, 'alertdialog');
    urls.length = 0;
    await user.click(within(dialog).getByRole('button', { name: 'Excluir' }));
    await vi.waitFor(() => {
      expect(urls.some((url) => url.pathname.endsWith('/records'))).toBe(true);
      expect(urls.some((url) => url.searchParams.has('disciplineId'))).toBe(true);
    });
  });
});
