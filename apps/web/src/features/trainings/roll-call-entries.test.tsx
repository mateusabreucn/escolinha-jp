import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { coachUser, mockSession } from '@/test/api-mocks';
import { server } from '@/test/msw-server';
import { renderRoutes } from '@/test/render-routes';
import {
  ASSIGNMENT_ID,
  NEW_ASSIGNMENT_ID,
  OTHER_ASSIGNMENT_ID,
  detail,
  mockAssignment,
  mockWeek,
  mockWrite,
  reachedAna,
  useFixedWeek,
  weekAssignment,
  weekPayload,
} from './assignment-fixtures';

useFixedWeek();

const SESSION = '0198c7a0-0000-7000-8000-00000000a001';

describe('"Minha semana" cards', () => {
  it('offers the roll call from the training day on, with its progress', async () => {
    mockSession(coachUser);
    mockWeek(() =>
      weekPayload([
        weekAssignment({ date: '2026-12-01' }),
        weekAssignment({
          id: OTHER_ASSIGNMENT_ID,
          attendance: { sessionId: SESSION, marked: 3, expected: 5 },
        }),
        weekAssignment({
          id: NEW_ASSIGNMENT_ID,
          date: '2026-12-03',
          attendance: null,
        }),
      ]),
    );

    renderRoutes('/semana');

    const tuesday = await screen.findByRole('region', { name: 'terça-feira, 01/12' });
    expect(within(tuesday).getByRole('link', { name: 'Fazer chamada' })).toHaveAttribute(
      'href',
      `/chamada/${ASSIGNMENT_ID}`,
    );
    // Inside the card of its training: one box holds both links, and neither has its own.
    const card = within(tuesday).getByRole('listitem');
    expect(card).toHaveClass('rounded-md', 'border');
    for (const link of within(card).getAllByRole('link')) {
      expect(link).not.toHaveClass('border');
    }
    expect(
      within(card)
        .getAllByRole('link')
        .map((link) => link.getAttribute('href')),
    ).toEqual([`/atribuicoes/${ASSIGNMENT_ID}`, `/chamada/${ASSIGNMENT_ID}`]);
    const wednesday = screen.getByRole('region', { name: 'quarta-feira, 02/12' });
    expect(
      within(wednesday).getByRole('link', { name: 'Chamada: 3 de 5 marcados' }),
    ).toHaveAttribute('href', `/chamada/${OTHER_ASSIGNMENT_ID}`);
    const thursday = screen.getByRole('region', { name: 'quinta-feira, 03/12' });
    expect(within(thursday).queryByRole('link', { name: /chamada/i })).not.toBeInTheDocument();
  });

  it('says when every athlete is marked', async () => {
    mockSession(coachUser);
    mockWeek(() =>
      weekPayload([weekAssignment({ attendance: { sessionId: SESSION, marked: 5, expected: 5 } })]),
    );

    renderRoutes('/semana');

    expect(await screen.findByRole('link', { name: 'Chamada completa' })).toBeVisible();
  });
});

describe('"Chamada" on a scheduled training', () => {
  it('offers "Fazer chamada" before the roll call is opened', async () => {
    mockSession(coachUser);
    mockAssignment(detail({ reached: [reachedAna] }));

    renderRoutes(`/atribuicoes/${ASSIGNMENT_ID}`);

    const section = await screen.findByRole('region', { name: 'Chamada' });
    expect(await within(section).findByRole('link', { name: 'Fazer chamada' })).toHaveAttribute(
      'href',
      `/chamada/${ASSIGNMENT_ID}`,
    );
  });

  it('shows the progress of an opened roll call', async () => {
    mockSession(coachUser);
    mockAssignment(detail({ reached: [reachedAna] }));
    server.use(
      http.get('*/api/assignments/:id/attendance', () =>
        HttpResponse.json({
          id: SESSION,
          assignmentId: ASSIGNMENT_ID,
          date: '2026-12-02',
          openedAt: '2026-12-02T14:00:00.000Z',
          openedBy: { userId: SESSION, fullName: 'Caio Treinador' },
          records: [
            {
              athleteId: SESSION,
              fullName: 'Ana Lima',
              status: 'present',
              effectiveStatus: 'present',
              note: null,
              markedAt: '2026-12-02T14:05:00.000Z',
              markedBy: null,
              added: false,
              personalized: false,
              justification: null,
            },
          ],
        }),
      ),
    );

    renderRoutes(`/atribuicoes/${ASSIGNMENT_ID}`);

    const section = await screen.findByRole('region', { name: 'Chamada' });
    expect(await within(section).findByRole('link', { name: 'Chamada completa' })).toHaveAttribute(
      'href',
      `/chamada/${ASSIGNMENT_ID}`,
    );
  });

  it('says the roll call opens on the day for a future training', async () => {
    mockSession(coachUser);
    mockAssignment(detail({ reached: [reachedAna], date: '2026-12-09' }));

    renderRoutes(`/atribuicoes/${ASSIGNMENT_ID}`);

    const section = await screen.findByRole('region', { name: 'Chamada' });
    expect(await within(section).findByText('A chamada abre no dia do treino.')).toBeVisible();
    expect(within(section).queryByRole('link')).not.toBeInTheDocument();
  });

  it('is hidden when the API says the viewer does not manage the training', async () => {
    mockSession(coachUser);
    mockAssignment(detail({ reached: [reachedAna], canUpdate: false, canDelete: false }));

    renderRoutes(`/atribuicoes/${ASSIGNMENT_ID}`);

    await screen.findByRole('heading', { level: 1, name: 'Velocidade e saída' });
    expect(screen.queryByRole('region', { name: 'Chamada' })).not.toBeInTheDocument();
  });

  it('shows the API message when the training already has a roll call', async () => {
    mockSession(coachUser);
    mockAssignment(detail({ reached: [reachedAna], hasFeedback: false }));
    const message =
      'Este treino agendado já tem chamada e não pode ser excluído nem mudar de data.';
    mockWrite('delete', `/assignments/${ASSIGNMENT_ID}`, {
      status: 409,
      code: 'assignment_has_attendance',
      message,
    });
    const user = userEvent.setup();
    renderRoutes(`/atribuicoes/${ASSIGNMENT_ID}`);

    await user.click(await screen.findByRole('button', { name: 'Excluir treino agendado' }));
    const dialog = await screen.findByRole('alertdialog');
    await user.click(within(dialog).getByRole('button', { name: 'Excluir' }));

    await waitFor(() => expect(within(dialog).getByText(message)).toBeVisible());
  });
});
