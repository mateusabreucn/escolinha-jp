import type { AssignmentDetail, CurrentUser } from '@escolinha/api-client';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { mockSession } from '@/test/api-mocks';
import { server } from '@/test/msw-server';
import { renderRoutes } from '@/test/render-routes';
import {
  ASSIGNMENT_ID,
  OTHER_ASSIGNMENT_ID,
  anaTarget,
  detail,
  mockAssignment,
  mockWeek,
  reachedAna,
  reachedBruno,
  useFixedWeek,
  weekAssignment,
  weekPayload,
} from './assignment-fixtures';
import { errorBody, otherCoachUser, ownerUser } from './test-fixtures';

useFixedWeek();

const PATH = `/atribuicoes/${ASSIGNMENT_ID}`;
const ANSWERED_LOCK =
  'Este treino agendado já tem respostas, por isso não pode ser editado nem excluído.';

function openAssignment(initial: AssignmentDetail = detail(), actor: CurrentUser = ownerUser) {
  mockSession(actor);
  const box = mockAssignment(initial);
  const rendered = renderRoutes(PATH);
  return { ...rendered, box, user: userEvent.setup() };
}

const athletes = () => screen.findByRole('list', { name: 'Atletas do treino' });
const edit = () => screen.queryByRole('button', { name: 'Editar' });
const remove = () => screen.queryByRole('button', { name: 'Excluir treino agendado' });

type Personalized = AssignmentDetail['exclusions'][number]['personalized'];

describe('the row of an athlete with a personalized training (DEV-185)', () => {
  const HINT = 'Para restaurar, exclua antes o treino personalizado.';
  const ANSWERED = 'O atleta já respondeu o treino personalizado.';
  const FOREIGN = 'Treino personalizado por outro(a) treinador(a).';

  async function excludedRow(personalized: Personalized) {
    const opened = openAssignment(
      detail({
        reached: [reachedBruno],
        exclusions: [
          { athleteId: 'athlete-ana', fullName: 'Ana Lima', reason: 'customized', personalized },
        ],
      }),
    );
    const list = await screen.findByRole('list', { name: 'Excluídos' });
    const row = within(list).getByRole('listitem', { name: 'Ana Lima' });
    return { ...opened, row: within(row) };
  }

  const copy = (overrides: Partial<NonNullable<Personalized>> = {}) => ({
    assignmentId: OTHER_ASSIGNMENT_ID,
    hasFeedback: false,
    canOpen: true,
    ...overrides,
  });

  type Row = Awaited<ReturnType<typeof excludedRow>>['row'];

  const link = (row: Row) => row.queryByRole('link', { name: 'Ver treino personalizado' });
  const restore = (row: Row) => row.queryByRole('button', { name: 'Restaurar' });

  it('offers "Restaurar" when no copy is left', async () => {
    const { row } = await excludedRow(null);

    expect(restore(row)).toBeVisible();
    expect(link(row)).not.toBeInTheDocument();
    for (const text of [HINT, ANSWERED, FOREIGN]) {
      expect(row.queryByText(text)).not.toBeInTheDocument();
    }
  });

  it('links to an unanswered copy and says to delete it first, with no "Restaurar"', async () => {
    const { row } = await excludedRow(copy());

    expect(link(row)).toHaveAttribute('href', `/atribuicoes/${OTHER_ASSIGNMENT_ID}`);
    expect(row.getByText(HINT)).toBeVisible();
    expect(restore(row)).not.toBeInTheDocument();
    expect(row.queryByText(ANSWERED)).not.toBeInTheDocument();
    expect(row.queryByText(FOREIGN)).not.toBeInTheDocument();
  });

  it('says an answered copy was answered and links to it, with no way to restore', async () => {
    const { row } = await excludedRow(copy({ hasFeedback: true }));

    expect(row.getByText(ANSWERED)).toBeVisible();
    expect(link(row)).toHaveAttribute('href', `/atribuicoes/${OTHER_ASSIGNMENT_ID}`);
    expect(row.queryByText(HINT)).not.toBeInTheDocument();
    expect(restore(row)).not.toBeInTheDocument();
  });

  it('names a copy the caller cannot open, with no link, hint or "Restaurar"', async () => {
    const { row } = await excludedRow(copy({ canOpen: false }));

    expect(row.getByText(FOREIGN)).toBeVisible();
    expect(link(row)).not.toBeInTheDocument();
    expect(row.queryByText(HINT)).not.toBeInTheDocument();
    expect(row.queryByText(ANSWERED)).not.toBeInTheDocument();
    expect(restore(row)).not.toBeInTheDocument();
  });

  it('also says an unopenable copy was answered', async () => {
    const { row } = await excludedRow(copy({ canOpen: false, hasFeedback: true }));

    expect(row.getByText(FOREIGN)).toBeVisible();
    expect(row.getByText(ANSWERED)).toBeVisible();
    expect(link(row)).not.toBeInTheDocument();
    expect(row.queryByText(HINT)).not.toBeInTheDocument();
    expect(restore(row)).not.toBeInTheDocument();
  });

  it('opens the copy from the link', async () => {
    const { router, user, row } = await excludedRow(copy());
    server.use(
      http.get(`*/api/assignments/${OTHER_ASSIGNMENT_ID}`, () =>
        HttpResponse.json(
          detail({ id: OTHER_ASSIGNMENT_ID, target: anaTarget, reached: [reachedAna] }),
        ),
      ),
    );

    await user.click(row.getByRole('link', { name: 'Ver treino personalizado' }));

    await waitFor(() =>
      expect(router.state.location.pathname).toBe(`/atribuicoes/${OTHER_ASSIGNMENT_ID}`),
    );
    expect(
      within(await athletes()).getByRole('listitem', { name: 'Ana Lima' }),
    ).toBeInTheDocument();
  });
});

describe('"Editar" and "Excluir treino agendado" follow the API flags (DEV-185)', () => {
  /** An individual training another coach created: the panel's own rule says no to `ownerUser`. */
  const individual = (overrides: Partial<AssignmentDetail>) =>
    detail({
      target: anaTarget,
      reached: [reachedAna],
      createdBy: otherCoachUser.id,
      ...overrides,
    });

  it.each([
    ['both to a coach of the athlete who did not create it', true, true],
    ['only "Editar" when only `canUpdate` is true', true, false],
    ['only "Excluir treino agendado" when only `canDelete` is true', false, true],
  ])('offers %s', async (_, canUpdate, canDelete) => {
    openAssignment(individual({ canUpdate, canDelete }));
    await athletes();

    expect(edit() !== null).toBe(canUpdate);
    expect(remove() !== null).toBe(canDelete);
  });

  it('offers neither to the creator when the API refuses both', async () => {
    openAssignment(detail({ reached: [reachedAna], canUpdate: false, canDelete: false }));
    await athletes();

    expect(edit()).not.toBeInTheDocument();
    expect(remove()).not.toBeInTheDocument();
  });

  it.each([
    ['both flags', true, true],
    ['only `canUpdate`', true, false],
    ['only `canDelete`', false, true],
  ])('explains the answered lock with %s', async (_, canUpdate, canDelete) => {
    openAssignment(individual({ hasFeedback: true, canUpdate, canDelete }));
    await athletes();

    expect(screen.getByText(ANSWERED_LOCK)).toBeVisible();
    expect(edit()).not.toBeInTheDocument();
    expect(remove()).not.toBeInTheDocument();
  });

  it('explains no lock to someone the API lets do neither', async () => {
    openAssignment(detail({ hasFeedback: true, canUpdate: false, canDelete: false }));
    await athletes();

    expect(screen.queryByText(ANSWERED_LOCK)).not.toBeInTheDocument();
  });
});

describe('an inactive athlete on a group training (DEV-185)', () => {
  const row = async (name: string) =>
    within(within(await athletes()).getByRole('listitem', { name }));

  it('is offered neither "Personalizar" nor "Excluir do treino"', async () => {
    openAssignment(detail({ reached: [{ ...reachedAna, status: 'inactive' }] }));

    const ana = await row('Ana Lima');
    expect(ana.getByText('Inativo')).toBeVisible();
    expect(ana.queryByRole('button')).not.toBeInTheDocument();
  });

  it('leaves both for an athlete on leave', async () => {
    openAssignment(detail({ reached: [{ ...reachedAna, status: 'on_leave' }] }));

    const ana = await row('Ana Lima');
    expect(ana.getByRole('button', { name: 'Personalizar para este atleta' })).toBeVisible();
    expect(ana.getByRole('button', { name: 'Excluir do treino' })).toBeVisible();
  });
});

describe('a scheduled training whose id in the address is broken (DEV-185)', () => {
  function openWith(status: number, code: string) {
    mockSession(ownerUser);
    server.use(
      http.get('*/api/assignments/:id', () => HttpResponse.json(errorBody(code, 'x'), { status })),
    );
    renderRoutes('/atribuicoes/b1c2d3e4-1a2b');
  }

  it('says it was not found, with the way back and no retry', async () => {
    openWith(400, 'validation_failed');

    expect(await screen.findByText('Treino agendado não encontrado.')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Voltar à semana' })).toHaveAttribute(
      'href',
      '/semana',
    );
    expect(screen.queryByRole('button', { name: 'Tentar novamente' })).not.toBeInTheDocument();
  });

  it('keeps the retry for another refused request', async () => {
    openWith(400, 'bad_request');

    expect(await screen.findByRole('button', { name: 'Tentar novamente' })).toBeVisible();
    expect(screen.queryByText('Treino agendado não encontrado.')).not.toBeInTheDocument();
  });
});

describe('a coach of the athlete and the individual training of another coach (DEV-185)', () => {
  it('sees it in "Minha semana", opens it and manages it', async () => {
    mockSession(ownerUser);
    const theirs = { target: anaTarget, createdBy: otherCoachUser.id };
    mockAssignment(detail({ ...theirs, reached: [reachedAna] }));
    // After the `:id` handler, which would also answer `/assignments/week`.
    mockWeek(() => weekPayload([weekAssignment(theirs)]));
    const { router } = renderRoutes('/semana');

    await userEvent.setup().click(await screen.findByRole('link', { name: /Velocidade e saída/ }));

    expect(router.state.location.pathname).toBe(PATH);
    expect(await screen.findByRole('button', { name: 'Editar' })).toBeVisible();
    expect(remove()).toBeVisible();
  });
});
