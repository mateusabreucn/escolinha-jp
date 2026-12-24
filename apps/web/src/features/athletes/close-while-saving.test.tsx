import type { QueryClient } from '@tanstack/react-query';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';
import { adminUser, mockSession } from '@/test/api-mocks';
import { deferred } from '@/test/deferred';
import { server } from '@/test/msw-server';
import { renderRoutes } from '@/test/render-routes';
import {
  ATHLETE_ID,
  GUARDIAN_PERSON,
  LEVEL,
  MODALITY,
  guardian,
  health,
  managementUser,
  mockCatalogs,
  mockGuardians,
  mockHealth,
  mockProfile,
  mockSocioeconomic,
  profile,
  socioeconomic,
} from './test-fixtures';
import { pick } from '@/test/select';

/**
 * Each test closes the dialog or leaves the tab while the save is in flight, then lets the answer
 * arrive: the screen must still show the refreshed data (DEV-322).
 */
const PATH = `/atletas/${ATHLETE_ID}`;
const API = `*/api/athletes/${ATHLETE_ID}`;
const father = guardian({
  personId: GUARDIAN_PERSON.father,
  fullName: 'Carlos Souza',
  relationship: 'father',
  isPrimary: false,
  loginStatus: 'none',
  phone: null,
  contactEmail: 'carlos@example.com',
});

type User = ReturnType<typeof userEvent.setup>;

beforeEach(() => {
  mockSession(managementUser);
  mockCatalogs();
  mockProfile();
  mockHealth();
  mockSocioeconomic();
  mockGuardians([guardian(), father]);
  server.use(
    http.get('*/api/athletes', () =>
      HttpResponse.json({ view: 'full', page: 1, pageSize: 25, total: 0, athletes: [] }),
    ),
  );
});

/** Serves the profile from `state.current`, so a write can change what the next read returns. */
function liveProfile(initial = profile()) {
  const state = { current: initial };
  server.use(http.get(API, () => HttpResponse.json(state.current)));
  return state;
}

/** Holds the response of a write until `release()`, then runs `apply` and answers. */
function held(
  method: 'put' | 'patch' | 'post' | 'delete',
  path: string,
  apply: () => Response | void,
  status = 200,
) {
  const answer = deferred();
  server.use(
    http[method](path, async () => {
      await answer.promise;
      return (
        apply() ??
        (status === 204 ? new HttpResponse(null, { status }) : HttpResponse.json({}, { status }))
      );
    }),
  );
  return answer;
}

async function openTab(user: User, name: string) {
  await user.click(await screen.findByRole('tab', { name }));
}

async function openGuardians(user: User) {
  await openTab(user, 'Responsáveis');
  return screen.findByRole('list', { name: 'Responsáveis' });
}

function card(list: HTMLElement, name: string) {
  return within(list).getByRole('listitem', { name });
}

/** The data cached for the query whose generated id is exactly `id`. */
function cached(queryClient: QueryClient, id: string): unknown {
  return queryClient
    .getQueryCache()
    .findAll()
    .find(({ queryKey }) => (queryKey[0] as { _id?: string })._id === id)?.state.data;
}

/** Leaves the profile for the list, then returns, while the save is still in flight. */
async function leavePageAndComeBack(user: User, router: ReturnType<typeof renderRoutes>['router']) {
  await user.click(
    within(screen.getByRole('main')).getByRole('link', { name: 'Voltar aos atletas' }),
  );
  await screen.findByRole('heading', { level: 1, name: 'Atletas' });
  await router.navigate(-1);
  await screen.findByRole('tab', { name: 'Dados' });
}

describe('guardians tab', () => {
  it('shows the new relationship after the tab was left while saving the edit', async () => {
    const user = userEvent.setup();
    let rows = [guardian(), father];
    server.use(
      http.get(`${API}/guardians`, () => HttpResponse.json({ view: 'full', guardians: rows })),
    );
    const answer = held('patch', `${API}/guardians/:personId`, () => {
      rows = [guardian(), { ...father, isPrimary: true }];
      return HttpResponse.json(rows[1]);
    });
    renderRoutes(PATH);
    const list = await openGuardians(user);
    await user.click(
      within(card(list, 'Carlos Souza')).getByRole('button', { name: 'Tornar principal' }),
    );
    await openTab(user, 'Dados');
    const again = await openGuardians(user);
    answer.release();

    await waitFor(() =>
      expect(within(card(again, 'Carlos Souza')).getByText('Principal')).toBeVisible(),
    );
  });

  it('shows the invited status after the tab was left while sending the invite', async () => {
    const user = userEvent.setup();
    let rows = [guardian(), father];
    server.use(
      http.get(`${API}/guardians`, () => HttpResponse.json({ view: 'full', guardians: rows })),
    );
    const answer = held('post', `${API}/guardians/:personId/invite`, () => {
      rows = [guardian(), { ...father, loginStatus: 'invited' }];
      return HttpResponse.json({
        loginStatus: 'invited',
        email: 'carlos@example.com',
        resent: false,
      });
    });
    renderRoutes(PATH);
    const list = await openGuardians(user);
    await user.click(
      within(card(list, 'Carlos Souza')).getByRole('button', { name: 'Enviar convite' }),
    );
    await openTab(user, 'Dados');
    const again = await openGuardians(user);
    answer.release();

    await waitFor(() =>
      expect(within(card(again, 'Carlos Souza')).getByText('Convite enviado')).toBeVisible(),
    );
  });

  it('lists the new guardian after "Cancelar" was used while adding', async () => {
    const user = userEvent.setup();
    let rows = [guardian(), father];
    server.use(
      http.get(`${API}/guardians`, () => HttpResponse.json({ view: 'full', guardians: rows })),
    );
    const answer = held(
      'post',
      `${API}/guardians`,
      () => {
        rows = [...rows, guardian({ personId: 'p3', fullName: 'Ana Lima', isPrimary: false })];
        return HttpResponse.json({ match: 'new', guardian: rows[2] }, { status: 201 });
      },
      201,
    );
    renderRoutes(PATH);
    await openGuardians(user);
    await user.click(screen.getByRole('button', { name: 'Adicionar responsável' }));
    const dialog = await screen.findByRole('dialog', { name: 'Adicionar responsável' });
    await user.type(within(dialog).getByLabelText('CPF'), '39053344705');
    await user.type(within(dialog).getByLabelText('Nome completo'), 'Ana Lima');
    await pick(user, within(dialog).getByLabelText('Parentesco'), 'Avô ou avó');
    await user.click(within(dialog).getByRole('button', { name: 'Adicionar' }));
    await within(dialog).findByRole('button', { name: 'Adicionando…' });
    await user.click(within(dialog).getByRole('button', { name: 'Cancelar' }));
    answer.release();

    expect(await screen.findByText('Ana Lima')).toBeVisible();
  });

  it('shows the new email after "Cancelar" was used while saving the contact', async () => {
    const user = userEvent.setup();
    let rows = [guardian(), father];
    server.use(
      http.get(`${API}/guardians`, () => HttpResponse.json({ view: 'full', guardians: rows })),
    );
    const answer = held('patch', `${API}/guardians/:personId`, () => {
      rows = [guardian(), { ...father, contactEmail: 'novo@example.com' }];
      return HttpResponse.json(rows[1]);
    });
    renderRoutes(PATH);
    const list = await openGuardians(user);
    await user.click(
      within(card(list, 'Carlos Souza')).getByRole('button', { name: 'Editar contato' }),
    );
    const dialog = await screen.findByRole('dialog', { name: 'Editar contato' });
    const email = within(dialog).getByLabelText('E-mail');
    await user.clear(email);
    await user.type(email, 'novo@example.com');
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));
    await user.click(await within(dialog).findByRole('button', { name: 'Cancelar' }));
    answer.release();

    expect(await screen.findByText('novo@example.com')).toBeVisible();
  });

  it('drops the guardian after "Cancelar" was used while removing', async () => {
    const user = userEvent.setup();
    let rows = [guardian(), father];
    server.use(
      http.get(`${API}/guardians`, () => HttpResponse.json({ view: 'full', guardians: rows })),
    );
    const answer = held(
      'delete',
      `${API}/guardians/:personId`,
      () => {
        rows = [guardian()];
        return new HttpResponse(null, { status: 204 });
      },
      204,
    );
    renderRoutes(PATH);
    const list = await openGuardians(user);
    await user.click(within(card(list, 'Carlos Souza')).getByRole('button', { name: 'Remover' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Remover responsável?' });
    await user.click(within(dialog).getByRole('button', { name: 'Remover responsável' }));
    await within(dialog).findByRole('button', { name: 'Removendo…' });
    await user.click(within(dialog).getByRole('button', { name: 'Cancelar' }));
    answer.release();

    await waitFor(() => expect(screen.queryByText('Carlos Souza')).not.toBeInTheDocument());
  });
});

describe('sport tab', () => {
  it('shows the new level after "Cancelar" was used while saving it', async () => {
    const user = userEvent.setup();
    const state = liveProfile();
    const answer = held('put', `${API}/level`, () => {
      state.current = profile({ technicalLevel: { id: LEVEL.advanced, name: 'Avançado' } });
      return HttpResponse.json(state.current);
    });
    renderRoutes(PATH);
    await openTab(user, 'Esporte');
    await user.click(await screen.findByRole('button', { name: 'Alterar nível' }));
    const dialog = await screen.findByRole('dialog', { name: 'Alterar nível técnico' });
    await pick(user, within(dialog).getByLabelText('Novo nível'), 'Avançado');
    await user.click(within(dialog).getByRole('button', { name: 'Salvar nível' }));
    await user.click(await within(dialog).findByRole('button', { name: 'Cancelar' }));
    answer.release();

    expect(await screen.findByText('Avançado')).toBeVisible();
  });

  it('shows the new status after "Cancelar" was used while saving it', async () => {
    const user = userEvent.setup();
    const state = liveProfile();
    const answer = held('put', `${API}/status`, () => {
      state.current = profile({ status: 'inactive', leftAt: '2026-12-15' });
      return HttpResponse.json(state.current);
    });
    renderRoutes(PATH);
    await openTab(user, 'Esporte');
    await user.click(await screen.findByRole('button', { name: 'Alterar situação' }));
    const dialog = await screen.findByRole('dialog', { name: 'Alterar situação' });
    await pick(user, within(dialog).getByLabelText('Nova situação'), 'Inativo');
    await user.click(within(dialog).getByRole('button', { name: 'Salvar situação' }));
    await user.click(await within(dialog).findByRole('button', { name: 'Cancelar' }));
    answer.release();

    const panel = screen.getByRole('tabpanel', { name: 'Esporte' });
    expect(await within(panel).findByText('Inativo')).toBeVisible();
  });

  it('drops the modality after "Cancelar" was used while ending it', async () => {
    const user = userEvent.setup();
    const state = liveProfile();
    const answer = held('post', `${API}/modalities/${MODALITY.m100}/end`, () => {
      state.current = profile({ modalities: [] });
      return HttpResponse.json(state.current);
    });
    renderRoutes(PATH);
    await openTab(user, 'Esporte');
    await user.click(await screen.findByRole('button', { name: 'Encerrar 100 m' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Encerrar 100 m?' });
    await user.click(within(dialog).getByRole('button', { name: 'Encerrar modalidade' }));
    await user.click(await within(dialog).findByRole('button', { name: 'Cancelar' }));
    answer.release();

    expect(await screen.findByText('Nenhuma modalidade ativa.')).toBeVisible();
  });

  it('lists the added modality after the tab was left while adding it', async () => {
    const user = userEvent.setup();
    const state = liveProfile();
    const answer = held(
      'post',
      `${API}/modalities`,
      () => {
        state.current = profile({
          modalities: [
            ...profile().modalities,
            {
              id: MODALITY.jump,
              name: 'Salto em distância',
              parentId: null,
              startedAt: '2026-12-15',
            },
          ],
        });
        return HttpResponse.json(state.current, { status: 201 });
      },
      201,
    );
    renderRoutes(PATH);
    await openTab(user, 'Esporte');
    await pick(user, await screen.findByLabelText('Adicionar modalidade'), 'Salto em distância');
    await user.click(screen.getByRole('button', { name: 'Adicionar' }));
    await openTab(user, 'Dados');
    await openTab(user, 'Esporte');
    answer.release();
    const panel = screen.getByRole('tabpanel', { name: 'Esporte' });
    await waitFor(() =>
      expect(within(within(panel).getByRole('list')).getByText('Salto em distância')).toBeVisible(),
    );
  });
});

describe('health, socioeconomic, personal data, CBAt and invite', () => {
  it('refreshes the health data after the tab was left while saving', async () => {
    const user = userEvent.setup();
    let stored = health();
    server.use(http.get(`${API}/health`, () => HttpResponse.json(stored)));
    const answer = held('put', `${API}/health`, () => {
      stored = health({ allergies: 'Amendoim e leite' });
      return HttpResponse.json(stored);
    });
    const { queryClient } = renderRoutes(PATH);
    await openTab(user, 'Saúde');
    const form = await screen.findByRole('form', { name: 'Saúde' });
    const allergies = await within(form).findByLabelText('Alergias');
    await user.clear(allergies);
    await user.type(allergies, 'Amendoim e leite');
    await user.click(within(form).getByRole('button', { name: 'Salvar saúde' }));
    await openTab(user, 'Dados');
    await openTab(user, 'Saúde');
    answer.release();

    await waitFor(() =>
      expect(cached(queryClient, 'getApiAthletesByIdHealth')).toMatchObject({
        allergies: 'Amendoim e leite',
      }),
    );
  });

  it('refreshes the socioeconomic data after the tab was left while saving', async () => {
    const user = userEvent.setup();
    let stored = socioeconomic();
    server.use(http.get(`${API}/socioeconomic`, () => HttpResponse.json(stored)));
    const answer = held('put', `${API}/socioeconomic`, () => {
      stored = socioeconomic({ schoolType: 'Particular' });
      return HttpResponse.json(stored);
    });
    const { queryClient } = renderRoutes(PATH);
    await openTab(user, 'Socioeconômico');
    const form = await screen.findByRole('form', { name: 'Socioeconômico' });
    const school = await within(form).findByLabelText('Tipo de escola');
    await user.clear(school);
    await user.type(school, 'Particular');
    await user.click(within(form).getByRole('button', { name: 'Salvar socioeconômico' }));
    await openTab(user, 'Dados');
    await openTab(user, 'Socioeconômico');
    answer.release();

    await waitFor(() =>
      expect(cached(queryClient, 'getApiAthletesByIdSocioeconomic')).toMatchObject({
        schoolType: 'Particular',
      }),
    );
  });

  it('refreshes the profile after the page was left while saving the personal data', async () => {
    const user = userEvent.setup();
    const state = liveProfile();
    const answer = held('patch', API, () => {
      state.current = profile({ phone: '64991112222' });
      return HttpResponse.json(state.current);
    });
    const { router, queryClient } = renderRoutes(PATH);
    const phone = await screen.findByLabelText('Telefone');
    await user.clear(phone);
    await user.type(phone, '64991112222');
    await user.click(screen.getByRole('button', { name: 'Salvar alterações' }));
    await leavePageAndComeBack(user, router);
    answer.release();

    await waitFor(() =>
      expect(cached(queryClient, 'getApiAthletesById')).toMatchObject({ phone: '64991112222' }),
    );
  });

  it('refreshes the CBAt data after the page was left while saving', async () => {
    const user = userEvent.setup();
    let stored = {
      view: 'full',
      cbatNumber: '123456',
      cbatInscriptionValidUntil: '2027-03-31',
      susCardNumber: '898001234567890',
    };
    server.use(http.get(`${API}/cbat`, () => HttpResponse.json(stored)));
    const answer = held('patch', `${API}/cbat`, () => {
      stored = { ...stored, cbatNumber: '777' };
      return HttpResponse.json(stored);
    });
    const { router, queryClient } = renderRoutes(PATH);
    const group = await screen.findByRole('group', { name: 'CBAt' });
    const number = within(group).getByLabelText('Nº de registro CBAt');
    await user.clear(number);
    await user.type(number, '777');
    await user.click(within(group).getByRole('button', { name: 'Salvar dados da CBAt' }));
    await leavePageAndComeBack(user, router);
    answer.release();
    await waitFor(() =>
      expect(cached(queryClient, 'getApiAthletesByIdCbat')).toMatchObject({ cbatNumber: '777' }),
    );
  });

  it('refreshes the profile after the page was left while sending the athlete invite', async () => {
    const user = userEvent.setup();
    mockSession(adminUser);
    const state = liveProfile(profile({ birthDate: '2000-03-01' }));
    const answer = held('post', `${API}/invite`, () => {
      state.current = profile({ birthDate: '2000-03-01', fullName: 'Maria Convidada' });
      return HttpResponse.json({
        loginStatus: 'invited',
        email: 'maria@example.com',
        resent: false,
      });
    });
    const { router } = renderRoutes(PATH);
    await user.click(await screen.findByRole('button', { name: 'Enviar convite' }));
    await leavePageAndComeBack(user, router);
    answer.release();

    expect(await screen.findByRole('heading', { level: 1, name: 'Maria Convidada' })).toBeVisible();
  });
});
