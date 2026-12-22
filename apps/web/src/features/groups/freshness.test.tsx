import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import {
  ASSIGNMENT_ID,
  detail,
  mockAssignment,
  mockWeek,
  useFixedWeek,
  weekAssignment,
  weekPayload,
} from '@/features/trainings/assignment-fixtures';
import { mockAnswers } from '@/features/trainings/feedback-fixtures';
import { TRAINING_ID, mockTraining, training } from '@/features/trainings/test-fixtures';
import { coachUser, mockSession } from '@/test/api-mocks';
import { server } from '@/test/msw-server';
import { inToasts, renderRoutes } from '@/test/render-routes';
import {
  ana,
  mockCatalogs,
  mockCoaches,
  mockGroup,
  mockGroupWrite,
  mockMembers,
  mockPicker,
  pickerItem,
  sub14,
} from './test-fixtures';

useFixedWeek();

/**
 * Opens the three screens once so they are cached, with the panel's own rule that a cached answer
 * stays good for a while (`main.tsx`). Only an invalidation makes them ask again.
 */
async function visitThenStart(path: string) {
  mockSession(coachUser);
  mockCatalogs();
  mockCoaches();
  mockGroup(sub14);
  mockMembers(sub14.id, [ana]);
  mockPicker([pickerItem('athlete-eva', 'Eva Velocista')]);
  mockTraining(training());
  mockAnswers([]);
  const assignments = mockAssignment(detail());
  // After `mockAssignment`: its `/assignments/:id` would answer `/assignments/week` too.
  const week = { title: 'Antes' };
  mockWeek(() =>
    weekPayload([
      weekAssignment({ training: { id: TRAINING_ID, title: week.title, mode: 'prescribed' } }),
    ]),
  );
  const athletes = { name: 'Atleta Antes' };
  server.use(
    http.get('*/api/athletes', () =>
      HttpResponse.json({
        view: 'coach',
        page: 1,
        pageSize: 25,
        total: 1,
        athletes: [
          {
            id: 'athlete-ana',
            fullName: athletes.name,
            category: null,
            technicalLevel: null,
            modalities: [],
            status: 'active',
            hasPhoto: false,
          },
        ],
      }),
    ),
  );

  const rendered = renderRoutes('/semana');
  rendered.queryClient.setDefaultOptions({ queries: { retry: false, staleTime: Infinity } });
  const go = (to: string) => act(() => rendered.router.navigate(to));
  expect(await screen.findByText('Antes')).toBeVisible();
  await go('/atletas');
  expect(await screen.findByRole('link', { name: 'Atleta Antes' })).toBeVisible();
  await go(`/atribuicoes/${ASSIGNMENT_ID}`);
  expect(
    await screen.findByRole('heading', { level: 1, name: 'Velocidade e saída' }),
  ).toBeVisible();
  await go(path);

  /** What the API answers from now on, as after the change. */
  const change = () => {
    week.title = 'Depois';
    athletes.name = 'Atleta Depois';
    assignments.detail = detail({
      training: { id: TRAINING_ID, title: 'Treino depois', mode: 'prescribed' },
    });
  };
  return { ...rendered, go, change, user: userEvent.setup() };
}

type Screens = Awaited<ReturnType<typeof visitThenStart>>;

const SCREENS = [
  ['"Minha semana"', '/semana', () => screen.findByText('Depois')],
  [
    'the scheduled training',
    `/atribuicoes/${ASSIGNMENT_ID}`,
    () => screen.findByRole('heading', { level: 1, name: 'Treino depois' }),
  ],
  ['"Atletas"', '/atletas', () => screen.findByRole('link', { name: 'Atleta Depois' })],
] as const;

async function changeMembers({ change, user }: Screens) {
  const writes = mockGroupWrite('post', `/${sub14.id}/members/athlete-ana/leave`, {
    status: 200,
    body: ana,
    onSuccess: change,
  });
  await user.click(await screen.findByRole('button', { name: 'Remover Ana Lima' }));
  await user.click(
    within(await screen.findByRole('dialog')).getByRole('button', { name: 'Remover' }),
  );
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(writes).toHaveLength(1);
}

async function changeCoaches({ change, user }: Screens) {
  mockGroupWrite('put', `/${sub14.id}/coaches`, { status: 200, body: sub14, onSuccess: change });
  await user.click(await screen.findByRole('tab', { name: 'Treinadores' }));
  await user.click(await screen.findByRole('button', { name: 'Remover Bia Auxiliar' }));
  await user.click(screen.getByRole('button', { name: 'Salvar treinadores' }));
  await inToasts().findByText('Treinadores salvos.');
}

async function renameTraining({ change, user }: Screens) {
  server.use(
    http.patch('*/api/trainings/:id', () => {
      change();
      return HttpResponse.json(training({ title: 'Treino depois' }));
    }),
    http.put('*/api/trainings/:id/content', () => HttpResponse.json(training())),
  );
  const title = await screen.findByLabelText('Título');
  await user.clear(title);
  await user.type(title, 'Treino depois');
  await user.click(screen.getByRole('button', { name: 'Salvar treino' }));
  await screen.findByText('Treino salvo.');
}

const TRIGGERS = [
  ["a group's members change", `/grupos/${sub14.id}`, changeMembers],
  ["a group's coaches change", `/grupos/${sub14.id}`, changeCoaches],
  ['a training is renamed', `/treinos/${TRAINING_ID}`, renameTraining],
] as const;

describe.each(TRIGGERS)('after %s (DEV-182)', (_, path, trigger) => {
  it.each(SCREENS)('%s is fresh', async (_name, screenPath, fresh) => {
    const screens = await visitThenStart(path);

    await trigger(screens);
    await screens.go(screenPath);

    expect(await fresh()).toBeVisible();
  });
});
