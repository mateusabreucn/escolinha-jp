import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';
import { adminUser, coachUser, errorBody, mockSession } from '@/test/api-mocks';
import { server } from '@/test/msw-server';
import { renderRoutes } from '@/test/render-routes';
import {
  ATHLETE_ID,
  guardianUser,
  health,
  managementUser,
  mockCatalogs,
  mockGuardians,
  mockHealth,
  mockProfile,
  mockSocioeconomic,
  mockWrite,
  selfUser,
  trackRequests,
} from './test-fixtures';
import { pick } from '@/test/select';

const PATH = `/atletas/${ATHLETE_ID}`;
const HEALTH_PATH = `/api/athletes/${ATHLETE_ID}/health`;
const SENSITIVE = [
  HEALTH_PATH,
  `/api/athletes/${ATHLETE_ID}/socioeconomic`,
  `/api/athletes/${ATHLETE_ID}/guardians`,
];

beforeEach(() => {
  mockSession(guardianUser);
  mockCatalogs();
  mockProfile();
  mockHealth();
  mockSocioeconomic();
  mockGuardians();
});

async function openHealth(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole('tab', { name: 'Saúde' }));
  return screen.findByRole('form', { name: 'Saúde' });
}

describe('Saúde tab', () => {
  it.each([
    ['a guardian', guardianUser],
    ['the athlete', selfUser],
    ['management', managementUser],
    ['an admin', adminUser],
  ])('is shown to %s, who may read the health tier', async (_who, actor) => {
    mockSession(actor);
    renderRoutes(PATH);
    expect(await screen.findByRole('tab', { name: 'Saúde' })).toBeInTheDocument();
  });

  it('never requests the health, socioeconomic or guardians routes for a user without permission', async () => {
    mockSession(coachUser);
    const tracked = trackRequests();
    renderRoutes(PATH);

    expect(await screen.findByRole('heading', { level: 1, name: 'Maria Souza' })).toBeVisible();
    expect(screen.queryByRole('tab', { name: 'Saúde' })).not.toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: 'Socioeconômico' })).not.toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: 'Responsáveis' })).not.toBeInTheDocument();
    tracked.stop();
    for (const path of SENSITIVE) expect(tracked.urls).not.toContain(path);
  });

  it('does not request the health route until the tab is opened', async () => {
    const user = userEvent.setup();
    const tracked = trackRequests();
    renderRoutes(PATH);
    await screen.findByRole('tab', { name: 'Saúde' });
    expect(tracked.urls).not.toContain(HEALTH_PATH);
    await openHealth(user);
    tracked.stop();
    expect(tracked.urls).toContain(HEALTH_PATH);
  });

  it('shows the stored data and the emergency contact read-only, pointing to "Dados"', async () => {
    const user = userEvent.setup();
    renderRoutes(PATH);
    const form = await openHealth(user);

    expect(await within(form).findByLabelText('Tipo sanguíneo')).toHaveValue('O+');
    expect(within(form).getByLabelText('Alergias')).toHaveValue('Amendoim');
    expect(within(form).getByLabelText('Observações médicas')).toHaveValue('');
    expect(within(form).getByText('Joana Souza')).toBeInTheDocument();
    expect(within(form).getByText('(64) 98888-7777')).toBeInTheDocument();
    expect(within(form).getByText(/aba Dados/)).toBeInTheDocument();
    expect(within(form).queryByRole('textbox', { name: /emergência/ })).not.toBeInTheDocument();
  });

  it('lets a guardian edit the allergies and sends the whole tier, the emergency contact unchanged', async () => {
    const user = userEvent.setup();
    const bodies = mockWrite('put', `*${HEALTH_PATH}`, () =>
      HttpResponse.json(health({ allergies: 'Amendoim e leite' })),
    );
    renderRoutes(PATH);
    const form = await openHealth(user);

    const allergies = await within(form).findByLabelText('Alergias');
    await user.clear(allergies);
    await user.type(allergies, 'Amendoim e leite');
    await user.click(within(form).getByRole('button', { name: 'Salvar saúde' }));

    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0]).toEqual({
      bloodType: 'O+',
      allergies: 'Amendoim e leite',
      medicalNotes: null,
      emergencyContactName: 'Joana Souza',
      emergencyContactPhone: '64988887777',
    });
    expect(await within(form).findByRole('status')).toHaveTextContent('Dados de saúde salvos.');
  });

  it('does not save without a stored emergency contact, since the API would refuse the whole PUT', async () => {
    const user = userEvent.setup();
    const bodies = mockWrite('put', `*${HEALTH_PATH}`, () => HttpResponse.json(health()));
    mockHealth(health({ emergencyContactName: 'Carlos Souza', emergencyContactPhone: null }));
    renderRoutes(PATH);
    const form = await openHealth(user);
    await within(form).findByLabelText('Alergias');

    expect(within(form).getByRole('button', { name: 'Salvar saúde' })).toBeDisabled();
    expect(within(form).getByText(/Informe o contato de emergência na aba Dados/)).toBeVisible();
    expect(bodies).toHaveLength(0);
  });

  it('sends a cleared blood type as null', async () => {
    const user = userEvent.setup();
    const bodies = mockWrite('put', `*${HEALTH_PATH}`, () => HttpResponse.json(health()));
    renderRoutes(PATH);
    const form = await openHealth(user);

    await pick(user, await within(form).findByLabelText('Tipo sanguíneo'), 'Não informado');
    await user.click(within(form).getByRole('button', { name: 'Salvar saúde' }));

    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0]).toMatchObject({ bloodType: null });
  });

  it('shows the API message for a refused save', async () => {
    const user = userEvent.setup();
    mockWrite('put', `*${HEALTH_PATH}`, () =>
      HttpResponse.json(errorBody('validation_failed', 'Alergias: texto longo demais.'), {
        status: 400,
      }),
    );
    renderRoutes(PATH);
    const form = await openHealth(user);
    await user.type(await within(form).findByLabelText('Alergias'), ' x');
    await user.click(within(form).getByRole('button', { name: 'Salvar saúde' }));

    expect(await within(form).findByRole('alert')).toHaveTextContent(
      'Alergias: texto longo demais.',
    );
  });

  it('shows an error with a retry when the data cannot load', async () => {
    const user = userEvent.setup();
    server.use(
      http.get(`*${HEALTH_PATH}`, () =>
        HttpResponse.json(errorBody('internal', 'x'), { status: 500 }),
      ),
    );
    renderRoutes(PATH);
    await user.click(await screen.findByRole('tab', { name: 'Saúde' }));

    const panel = screen.getByRole('tabpanel', { name: 'Saúde' });
    expect(await within(panel).findByRole('alert')).toHaveTextContent(
      'Não foi possível carregar os dados de saúde.',
    );
    mockHealth();
    await user.click(within(panel).getByRole('button', { name: 'Tentar novamente' }));
    expect(await within(panel).findByLabelText('Alergias')).toHaveValue('Amendoim');
  });
});
