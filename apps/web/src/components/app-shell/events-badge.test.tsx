import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import {
  card,
  checklistRow,
  openParticipants,
  summary,
  version,
} from '@/features/events/participant-fixtures';
import { managementUser } from '@/features/events/test-fixtures';
import { coachUser, mockSession } from '@/test/api-mocks';
import { server } from '@/test/msw-server';
import { renderRoutes } from '@/test/render-routes';

function mockQueue(count: () => number) {
  const urls: URL[] = [];
  server.use(
    http.get('*/api/travel-authorizations', ({ request }) => {
      urls.push(new URL(request.url));
      return HttpResponse.json({
        authorizations: Array.from({ length: count() }, (_, index) => ({ id: `q${index}` })),
      });
    }),
  );
  return urls;
}

describe('the badge on "Eventos"', () => {
  it('counts the terms waiting for review, for management, in the sidebar and behind "Mais"', async () => {
    mockSession(managementUser);
    const urls = mockQueue(() => 3);
    renderRoutes('/minha-conta');

    expect(
      await screen.findByRole('link', { name: 'Eventos 3 autorizações para analisar' }),
    ).toBeVisible();
    expect(urls[0]?.searchParams.get('status')).toBe('pending');
    const more = screen.getByRole('button', { name: /^Mais/ });
    expect(more).toHaveTextContent('3 autorizações para analisar');
    await userEvent.setup().click(more);
    const menu = screen.getByRole('navigation', { name: 'Mais opções' });
    expect(
      within(menu).getByRole('link', { name: 'Eventos 3 autorizações para analisar' }),
    ).toBeVisible();
  });

  it('shows none when nothing waits', async () => {
    mockSession(managementUser);
    const urls = mockQueue(() => 0);
    renderRoutes('/minha-conta');
    await waitFor(() => expect(urls.length).toBeGreaterThan(0));
    expect(await screen.findByRole('link', { name: 'Eventos' })).toBeVisible();
  });

  it('never asks the queue for a coach', async () => {
    mockSession(coachUser);
    const urls = mockQueue(() => 3);
    renderRoutes('/minha-conta');
    expect(await screen.findByRole('link', { name: 'Eventos' })).toBeVisible();
    expect(urls).toEqual([]);
  });

  it('goes down after a review', async () => {
    let pending = 1;
    mockQueue(() => pending);
    server.use(
      http.get('*/api/events/:id/participations', () =>
        HttpResponse.json({
          view: 'checklist',
          participants: [
            checklistRow(undefined, {
              travelAuthorization: { required: true, status: 'pending', overdue: false },
            }),
          ],
        }),
      ),
      http.get('*/api/participations/:id/travel-authorizations', () =>
        HttpResponse.json(summary([version()])),
      ),
      http.post('*/api/travel-authorizations/:id/review', () => {
        pending = 0;
        return HttpResponse.json(version({ status: 'approved' }));
      }),
    );
    const { user } = await openParticipants();
    await screen.findByRole('link', { name: 'Eventos 1 autorização para analisar' });
    await user.click(
      within(await card('Ana Lima')).getByRole('button', { name: 'Ver autorização' }),
    );
    await user.click(await screen.findByRole('button', { name: 'Aprovar' }));
    expect(await screen.findByRole('link', { name: 'Eventos' })).toBeInTheDocument();
  });
});
