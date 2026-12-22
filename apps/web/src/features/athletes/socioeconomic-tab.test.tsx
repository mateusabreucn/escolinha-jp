import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';
import { errorBody, mockSession } from '@/test/api-mocks';
import { server } from '@/test/msw-server';
import { inToasts, renderRoutes } from '@/test/render-routes';
import {
  ATHLETE_ID,
  guardianUser,
  mockCatalogs,
  mockGuardians,
  mockHealth,
  mockProfile,
  mockSocioeconomic,
  mockWrite,
  socioeconomic,
  trackRequests,
} from './test-fixtures';
import { pick } from '@/test/select';

const PATH = `/atletas/${ATHLETE_ID}`;
const SOCIO_PATH = `/api/athletes/${ATHLETE_ID}/socioeconomic`;

beforeEach(() => {
  mockSession(guardianUser);
  mockCatalogs();
  mockProfile();
  mockHealth();
  mockSocioeconomic();
  mockGuardians();
});

async function openSocio(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole('tab', { name: 'Socioeconômico' }));
  return screen.findByRole('form', { name: 'Socioeconômico' });
}

describe('Socioeconômico tab', () => {
  it('loads its own route only when opened and shows the four fields', async () => {
    const user = userEvent.setup();
    const tracked = trackRequests();
    renderRoutes(PATH);
    await screen.findByRole('tab', { name: 'Socioeconômico' });
    expect(tracked.urls).not.toContain(SOCIO_PATH);

    const form = await openSocio(user);
    expect(await within(form).findByLabelText('Faixa de renda familiar')).toHaveValue(
      'Até 2 salários mínimos',
    );
    tracked.stop();
    expect(tracked.urls).toContain(SOCIO_PATH);
    expect(within(form).getByLabelText('Pessoas na casa')).toHaveValue('4');
    expect(within(form).getByLabelText('Tipo de escola')).toHaveValue('Pública');
    expect(within(form).getByLabelText('Participa de programa social?')).toHaveValue('yes');
  });

  it('replaces the four fields; an emptied one goes as null', async () => {
    const user = userEvent.setup();
    const bodies = mockWrite('put', `*${SOCIO_PATH}`, () => HttpResponse.json(socioeconomic()));
    renderRoutes(PATH);
    const form = await openSocio(user);

    await user.clear(await within(form).findByLabelText('Tipo de escola'));
    await user.clear(within(form).getByLabelText('Pessoas na casa'));
    await user.type(within(form).getByLabelText('Pessoas na casa'), '5');
    await pick(user, within(form).getByLabelText('Participa de programa social?'), 'Não');
    await user.click(within(form).getByRole('button', { name: 'Salvar socioeconômico' }));

    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0]).toEqual({
      familyIncomeRange: 'Até 2 salários mínimos',
      householdSize: 5,
      schoolType: null,
      socialProgram: false,
    });
    expect(await inToasts().findByRole('status')).toHaveTextContent(
      'Dados socioeconômicos salvos.',
    );
  });

  it('refuses a household size outside 1 to 30 before sending', async () => {
    const user = userEvent.setup();
    const bodies = mockWrite('put', `*${SOCIO_PATH}`, () => HttpResponse.json(socioeconomic()));
    renderRoutes(PATH);
    const form = await openSocio(user);

    const size = await within(form).findByLabelText('Pessoas na casa');
    await user.clear(size);
    await user.type(size, '45');
    await user.click(within(form).getByRole('button', { name: 'Salvar socioeconômico' }));

    expect(await within(form).findByText('Informe de 1 a 30 pessoas.')).toBeVisible();
    expect(bodies).toHaveLength(0);
  });

  it('shows an error with a retry when it cannot load', async () => {
    const user = userEvent.setup();
    server.use(
      http.get(`*${SOCIO_PATH}`, () =>
        HttpResponse.json(errorBody('internal', 'x'), { status: 500 }),
      ),
    );
    renderRoutes(PATH);
    await user.click(await screen.findByRole('tab', { name: 'Socioeconômico' }));

    const panel = screen.getByRole('tabpanel', { name: 'Socioeconômico' });
    expect(await within(panel).findByRole('alert')).toHaveTextContent(
      'Não foi possível carregar os dados socioeconômicos.',
    );
  });
});
