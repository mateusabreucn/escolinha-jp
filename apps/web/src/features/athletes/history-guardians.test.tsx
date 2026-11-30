import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';
import { errorBody, mockSession } from '@/test/api-mocks';
import { server } from '@/test/msw-server';
import { renderRoutes } from '@/test/render-routes';
import {
  ATHLETE_ID,
  GUARDIAN_PERSON,
  guardian,
  historyEntry,
  managementUser,
  mockCatalogs,
  mockGuardians,
  mockProfile,
  trackRequests,
} from './test-fixtures';

const PATH = `/atletas/${ATHLETE_ID}`;

function mockHistory(entries: ReturnType<typeof historyEntry>[]) {
  server.use(
    http.get('*/api/athletes/:id/history', () => HttpResponse.json({ entries, nextCursor: null })),
  );
}

const edit = historyEntry({
  id: 5,
  action: 'guardian.update',
  entity: 'athlete_guardian',
  changes: [
    {
      kind: 'changed',
      field: 'guardianPersonId',
      before: GUARDIAN_PERSON.mother,
      after: GUARDIAN_PERSON.mother,
    },
    { kind: 'changed', field: 'relationship', before: 'mother', after: 'legal_guardian' },
  ],
});

beforeEach(() => {
  mockSession(managementUser);
  mockCatalogs();
  mockProfile();
  mockGuardians([guardian()]);
});

async function openHistory(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole('tab', { name: 'Histórico' }));
  return screen.findByRole('list', { name: 'Histórico' });
}

describe('Histórico tab: guardian entries', () => {
  it('shows which guardian, by name, and never lists the guardian id as a change', async () => {
    mockHistory([edit]);
    const user = userEvent.setup();
    renderRoutes(PATH);
    const list = await openHistory(user);

    const item = within(list).getByRole('listitem');
    expect(await within(item).findByText('Responsável: Joana Souza')).toBeVisible();
    expect(within(item).getByText('Responsável atualizado')).toBeVisible();
    expect(within(item).getByText('Campos alterados: Parentesco')).toBeVisible();
    expect(item.textContent).not.toMatch(/guardianPersonId|a1111111/);
  });

  it('leaves the guardian out when the name is not known (a removed link), without breaking', async () => {
    mockGuardians([]);
    mockHistory([
      historyEntry({ ...edit, action: 'guardian.unlink', changes: edit.changes.slice(0, 1) }),
    ]);
    const user = userEvent.setup();
    renderRoutes(PATH);
    const list = await openHistory(user);

    const item = within(list).getByRole('listitem');
    expect(within(item).getByText('Responsável desvinculado')).toBeVisible();
    expect(item.textContent).not.toMatch(/Responsável:/);
    expect(item.textContent).not.toMatch(/Campos alterados/);
  });

  it('still shows the entry when the guardians list cannot be loaded', async () => {
    server.use(
      http.get('*/api/athletes/:id/guardians', () =>
        HttpResponse.json(errorBody('internal', 'x'), { status: 500 }),
      ),
    );
    mockHistory([edit]);
    const user = userEvent.setup();
    renderRoutes(PATH);
    const list = await openHistory(user);

    expect(within(list).getByText('Responsável atualizado')).toBeVisible();
    expect(within(list).queryByText(/Responsável: /)).not.toBeInTheDocument();
  });

  it('does not request the guardians list when no entry is about a guardian', async () => {
    mockHistory([historyEntry()]);
    const user = userEvent.setup();
    const tracked = trackRequests();
    renderRoutes(PATH);
    await openHistory(user);

    tracked.stop();
    expect(tracked.urls).not.toContain(`/api/athletes/${ATHLETE_ID}/guardians`);
  });
});
