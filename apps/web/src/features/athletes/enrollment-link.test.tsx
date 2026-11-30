import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { mockSession } from '@/test/api-mocks';
import { server } from '@/test/msw-server';
import { renderRoutes } from '@/test/render-routes';
import { detail, mockDetail, mockModalities } from '@/features/enrollments/test-fixtures';
import { ATHLETE_ID, managementUser, mockCatalogs, profile } from './test-fixtures';

describe('Link from an approved enrollment', () => {
  it('opens the athlete profile at /atletas/:id', async () => {
    const user = userEvent.setup();
    mockSession(managementUser);
    mockModalities();
    mockCatalogs();
    mockDetail(detail({ status: 'approved', athleteId: ATHLETE_ID }));
    server.use(http.get('*/api/athletes/:id', () => HttpResponse.json(profile())));
    const { router } = renderRoutes('/inscricoes/enr-1');

    await user.click(await screen.findByRole('link', { name: 'Abrir perfil do atleta' }));

    expect(router.state.location.pathname).toBe(`/atletas/${ATHLETE_ID}`);
    expect(await screen.findByRole('heading', { level: 1, name: 'Maria Souza' })).toBeVisible();
  });
});
