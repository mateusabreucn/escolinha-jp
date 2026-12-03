import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import {
  ASSIGNMENT_ID,
  OTHER_ASSIGNMENT_ID,
  detail,
  mockAssignment,
  mockWeek,
  useFixedWeek,
  weekAssignment,
  weekPayload,
} from '@/features/trainings/assignment-fixtures';
import {
  answer,
  comment,
  mockAnswers,
  mockThread,
  recordingTraining,
  thread,
} from '@/features/trainings/feedback-fixtures';
import { mockTraining } from '@/features/trainings/test-fixtures';
import { derivedUser, maria, mockAthletes } from '@/features/my-area/test-fixtures';
import { coachUser, mockSession } from '@/test/api-mocks';
import { renderRoutes } from '@/test/render-routes';

useFixedWeek();

const navigation = () => screen.getAllByRole('navigation', { name: 'Navegação principal' });

describe('the badge on "Minha semana"', () => {
  it('adds up the unread comments of this week, in both navigations', async () => {
    mockSession(coachUser);
    mockWeek(() =>
      weekPayload([
        weekAssignment({ unreadComments: 2 }),
        weekAssignment({ id: OTHER_ASSIGNMENT_ID, unreadComments: 1 }),
      ]),
    );

    renderRoutes('/minha-conta');

    await waitFor(() =>
      expect(
        screen.getAllByRole('link', { name: 'Minha semana 3 comentários novos' }),
      ).toHaveLength(2),
    );
  });

  it('shows no badge when everything is read', async () => {
    mockSession(coachUser);
    const calls = mockWeek(() => weekPayload([weekAssignment()]));

    renderRoutes('/minha-conta');

    await waitFor(() => expect(calls.length).toBeGreaterThan(0));
    expect(await screen.findAllByRole('link', { name: 'Minha semana' })).toHaveLength(2);
  });

  it('does not ask for the week when the user has no week of their own', async () => {
    mockSession(derivedUser([maria]));
    mockAthletes([maria]);
    const calls = mockWeek();

    renderRoutes(`/minha-area/${maria.athleteId}`);

    await screen.findByRole('heading', { level: 1, name: 'Maria Souza' });
    expect(calls).toHaveLength(0);
  });

  it('clears after the coach opens the thread', async () => {
    mockSession(coachUser);
    const state = { unread: 1 };
    mockAssignment(detail());
    // After `mockAssignment`: its `/assignments/:id` would answer `/assignments/week` too.
    mockWeek(() => weekPayload([weekAssignment({ unreadComments: state.unread })]));
    mockTraining(recordingTraining());
    mockAnswers([answer({ unreadComments: 1 })]);
    mockThread(thread([comment()]), () => {
      state.unread = 0;
    });
    renderRoutes(`/atribuicoes/${ASSIGNMENT_ID}`);
    const user = userEvent.setup();
    await waitFor(() =>
      expect(screen.getAllByRole('link', { name: 'Minha semana 1 comentário novo' })).toHaveLength(
        2,
      ),
    );

    const answers = await screen.findByRole('list', { name: 'Respostas' });
    await user.click(within(answers).getByRole('button', { name: /^Comentários/ }));

    await waitFor(() =>
      expect(screen.getAllByRole('link', { name: 'Minha semana' })).toHaveLength(2),
    );
    expect(navigation()).toHaveLength(2);
  });
});
