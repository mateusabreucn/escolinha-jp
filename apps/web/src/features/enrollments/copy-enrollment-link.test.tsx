import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { adminUser, coachUser, mockSession } from '@/test/api-mocks';
import { server } from '@/test/msw-server';
import { inToasts, renderRoutes } from '@/test/render-routes';
import { mockModalities, managementUser } from './test-fixtures';

const LINK = `${window.location.origin}/inscricao`;
const BUTTON = 'Copiar link de inscrição';

beforeEach(() => {
  mockModalities();
  server.use(
    http.get('*/api/health', () => HttpResponse.json({ status: 'ok', db: 'ok', version: 'x' })),
    http.get('*/api/enrollments', () =>
      HttpResponse.json({ page: 1, pageSize: 25, total: 0, enrollments: [] }),
    ),
  );
});

describe('Copy the public enrollment link', () => {
  it.each([
    ['admin', adminUser],
    ['management', managementUser],
    ['coach', coachUser],
  ])('is on the home page for %s and copies the link with a confirmation', async (_role, user) => {
    mockSession(user);
    const person = userEvent.setup();
    renderRoutes('/');

    await person.click(await screen.findByRole('button', { name: BUTTON }));

    expect(await inToasts().findByRole('status')).toHaveTextContent('Link copiado.');
    expect(await navigator.clipboard.readText()).toBe(LINK);
  });

  it('is hidden from a user with no staff role', async () => {
    mockSession({ ...coachUser, roles: [] });
    renderRoutes('/');

    await screen.findByRole('heading', { name: 'Início' });
    expect(screen.queryByRole('button', { name: BUTTON })).not.toBeInTheDocument();
  });

  it('is on the Inscrições page for management', async () => {
    mockSession(managementUser);
    const person = userEvent.setup();
    renderRoutes('/inscricoes');

    await person.click(await screen.findByRole('button', { name: BUTTON }));

    expect(await inToasts().findByText('Link copiado.')).toBeVisible();
    expect(await navigator.clipboard.readText()).toBe(LINK);
  });

  it('shows the link to copy by hand when the clipboard fails', async () => {
    mockSession(managementUser);
    const person = userEvent.setup();
    vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('denied'));
    renderRoutes('/');

    await person.click(await screen.findByRole('button', { name: BUTTON }));

    expect(await screen.findByText(/Não foi possível copiar/)).toBeVisible();
    expect(screen.getByRole('textbox', { name: 'Link de inscrição' })).toHaveValue(LINK);
    expect(inToasts().queryByText('Link copiado.')).not.toBeInTheDocument();
  });
});
