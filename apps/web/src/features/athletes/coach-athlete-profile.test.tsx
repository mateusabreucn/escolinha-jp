import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';
import { coachUser, errorBody, mockSession } from '@/test/api-mocks';
import { server } from '@/test/msw-server';
import { renderRoutes } from '@/test/render-routes';
import {
  ATHLETE_ID,
  GUARDIAN_PERSON,
  coachGuardian,
  coachProfile,
  health,
  mockCatalogs,
  mockCoachGuardians,
  mockCoachProfile,
  mockHealth,
  trackRequests,
} from './test-fixtures';

const PATH = `/atletas/${ATHLETE_ID}`;

beforeEach(() => {
  mockSession(coachUser);
  mockCatalogs();
  mockCoachProfile();
  mockHealth();
  mockCoachGuardians();
});

async function openTab(user: ReturnType<typeof userEvent.setup>, name: string) {
  await user.click(await screen.findByRole('tab', { name }));
  return screen.getByRole('tabpanel', { name });
}

/** The value written next to a term of a definition list. */
function valueOf(container: HTMLElement, term: string): HTMLElement {
  const label = within(container).getByText(term, { selector: 'dt' });
  return label.nextElementSibling as HTMLElement;
}

/** Nothing a coach could change: no field, no select, no file input and no button. */
function expectReadOnly(panel: HTMLElement) {
  expect(panel.querySelectorAll('input, select, textarea, button')).toHaveLength(0);
}

describe('Athlete profile for a coach', () => {
  it('shows the name, photo and status, and only the Dados, Esporte, Marcas, Frequência, Saúde and Responsáveis tabs', async () => {
    renderRoutes(PATH);

    expect(await screen.findByRole('heading', { level: 1, name: 'Maria Souza' })).toBeVisible();
    expect(screen.getByRole('img', { name: 'Foto de Maria Souza' })).toHaveAttribute(
      'src',
      expect.stringContaining(`/api/athletes/${ATHLETE_ID}/photo`),
    );
    const tabs = screen.getByRole('tablist', { name: 'Seções do perfil' });
    expect(
      within(tabs)
        .getAllByRole('tab')
        .map((tab) => tab.textContent),
    ).toEqual(['Dados', 'Esporte', 'Marcas', 'Frequência', 'Saúde', 'Responsáveis']);
    for (const tab of within(tabs).getAllByRole('tab')) expect(tab).toHaveClass('min-h-11');
    expect(screen.queryByText(NO_ACCESS)).not.toBeInTheDocument();
  });

  it('shows birth date, sex, phone and status in "Dados", with no CPF and nothing to edit', async () => {
    renderRoutes(PATH);

    const panel = await screen.findByRole('tabpanel', { name: 'Dados' });
    expect(valueOf(panel, 'Nome')).toHaveTextContent('Maria Souza');
    expect(valueOf(panel, 'Data de nascimento')).toHaveTextContent('10/05/2012');
    expect(valueOf(panel, 'Sexo')).toHaveTextContent('Feminino');
    expect(valueOf(panel, 'Telefone')).toHaveTextContent('(64) 99999-0000');
    expect(valueOf(panel, 'Situação')).toHaveTextContent('Ativo');
    expectReadOnly(panel);
    for (const label of [/CPF/, /\bRG\b/, /E-mail/, /CEP/, /Escola/, /Camiseta/]) {
      expect(screen.queryByText(label, { selector: 'dt, label' })).not.toBeInTheDocument();
    }
    expect(screen.queryByText('Alterar foto')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /convite/i })).not.toBeInTheDocument();
  });

  it('says "Não informado" for the data the athlete does not have', async () => {
    mockCoachProfile(
      coachProfile({
        birthDate: null,
        sex: null as never,
        phone: null,
        hasPhoto: false,
      }),
    );
    renderRoutes(PATH);

    const panel = await screen.findByRole('tabpanel', { name: 'Dados' });
    for (const term of ['Data de nascimento', 'Sexo', 'Telefone']) {
      expect(valueOf(panel, term)).toHaveTextContent('Não informado');
    }
    expect(screen.queryByRole('img', { name: 'Foto de Maria Souza' })).not.toBeInTheDocument();
    expect(screen.getByText('MS')).toBeInTheDocument();
  });

  it('shows category, level and modalities in "Esporte", read only', async () => {
    const user = userEvent.setup();
    renderRoutes(PATH);

    const panel = await openTab(user, 'Esporte');
    expect(valueOf(panel, 'Categoria')).toHaveTextContent('Sub-14');
    expect(valueOf(panel, 'Nível técnico')).toHaveTextContent('Iniciante');
    expect(valueOf(panel, 'Modalidades')).toHaveTextContent('100 m');
    expectReadOnly(panel);
  });

  it('calls the emergency contact with one tap from "Saúde"', async () => {
    const user = userEvent.setup();
    renderRoutes(PATH);

    const panel = await openTab(user, 'Saúde');
    const link = await within(panel).findByRole('link', {
      name: 'Ligar para Joana Souza, (64) 98888-7777',
    });
    expect(link).toHaveAttribute('href', 'tel:+5564988887777');
    expect(link).toHaveClass('min-h-11');
  });

  it('offers no call link when there is no emergency phone', async () => {
    mockHealth(health({ emergencyContactPhone: null }));
    const user = userEvent.setup();
    renderRoutes(PATH);

    const panel = await openTab(user, 'Saúde');
    await within(panel).findByText('Amendoim');
    expect(valueOf(panel, 'Telefone de emergência')).toHaveTextContent('Não informado');
    expect(within(panel).queryByRole('link')).not.toBeInTheDocument();
  });

  it('shows the health data in "Saúde", read only', async () => {
    const user = userEvent.setup();
    renderRoutes(PATH);

    const panel = await openTab(user, 'Saúde');
    expect(await within(panel).findByText('Amendoim')).toBeVisible();
    expect(valueOf(panel, 'Tipo sanguíneo')).toHaveTextContent('O+');
    expect(valueOf(panel, 'Alergias')).toHaveTextContent('Amendoim');
    expect(valueOf(panel, 'Observações médicas')).toHaveTextContent('Não informado');
    expect(valueOf(panel, 'Contato de emergência')).toHaveTextContent('Joana Souza');
    expect(valueOf(panel, 'Telefone de emergência')).toHaveTextContent('(64) 98888-7777');
    expectReadOnly(panel);
    expect(within(panel).queryByText(/aba Dados/)).not.toBeInTheDocument();
  });

  it('says "Não informado" for health data nobody filled in', async () => {
    const user = userEvent.setup();
    mockHealth(
      health({
        bloodType: null as never,
        allergies: null,
        medicalNotes: null,
        emergencyContactName: null,
        emergencyContactPhone: null,
      }),
    );
    renderRoutes(PATH);

    const panel = await openTab(user, 'Saúde');
    await waitFor(() => expect(within(panel).getAllByText('Não informado')).toHaveLength(5));
  });

  it('shows the health loading error with a retry, without the data', async () => {
    const user = userEvent.setup();
    server.use(
      http.get('*/api/athletes/:id/health', () =>
        HttpResponse.json(errorBody('internal', 'x'), { status: 500 }),
      ),
    );
    renderRoutes(PATH);

    const panel = await openTab(user, 'Saúde');
    expect(await within(panel).findByRole('alert')).toHaveTextContent(
      'Não foi possível carregar os dados de saúde.',
    );
    mockHealth();
    await user.click(within(panel).getByRole('button', { name: 'Tentar novamente' }));

    expect(await within(panel).findByText('Amendoim')).toBeVisible();
  });

  it('shows each guardian with relationship and a phone that calls with one tap', async () => {
    const user = userEvent.setup();
    mockCoachGuardians([
      coachGuardian(),
      coachGuardian({
        personId: GUARDIAN_PERSON.father,
        fullName: 'Carlos Souza',
        relationship: 'father',
        phone: null,
      }),
    ]);
    renderRoutes(PATH);

    const panel = await openTab(user, 'Responsáveis');
    const mother = await within(panel).findByRole('listitem', { name: 'Joana Souza' });
    expect(within(mother).getByText('Mãe')).toBeVisible();
    const call = within(mother).getByRole('link', {
      name: 'Ligar para Joana Souza, (64) 98888-7777',
    });
    expect(call).toHaveAttribute('href', 'tel:+5564988887777');
    expect(call).toHaveTextContent('(64) 98888-7777');
    expect(call).toHaveClass('min-h-11');
    const father = within(panel).getByRole('listitem', { name: 'Carlos Souza' });
    expect(within(father).getByText('Pai')).toBeVisible();
    expect(within(father).getByText('Telefone não informado')).toBeVisible();
    expect(within(father).queryByRole('link')).not.toBeInTheDocument();
    expectReadOnly(panel);
    expect(within(panel).queryByText('Acesso ao sistema')).not.toBeInTheDocument();
    expect(within(panel).queryByText('E-mail')).not.toBeInTheDocument();
  });

  it('shows the empty state of "Responsáveis"', async () => {
    const user = userEvent.setup();
    mockCoachGuardians([]);
    renderRoutes(PATH);

    const panel = await openTab(user, 'Responsáveis');
    expect(await within(panel).findByText('Nenhum responsável vinculado.')).toBeVisible();
    expectReadOnly(panel);
  });

  it('shows the guardians loading error with a retry', async () => {
    const user = userEvent.setup();
    server.use(
      http.get('*/api/athletes/:id/guardians', () =>
        HttpResponse.json(errorBody('internal', 'x'), { status: 500 }),
      ),
    );
    renderRoutes(PATH);

    const panel = await openTab(user, 'Responsáveis');
    expect(await within(panel).findByRole('alert')).toHaveTextContent(
      'Não foi possível carregar os responsáveis.',
    );
    mockCoachGuardians();
    await user.click(within(panel).getByRole('button', { name: 'Tentar novamente' }));

    expect(await within(panel).findByRole('listitem', { name: 'Joana Souza' })).toBeVisible();
  });

  it('never asks for socioeconomic data, documents or history, even by a ?aba= link', async () => {
    const requests = trackRequests();
    const user = userEvent.setup();
    renderRoutes(`${PATH}?aba=socioeconomico`);

    expect(await screen.findByRole('tab', { name: 'Dados' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    for (const name of ['Esporte', 'Saúde', 'Responsáveis']) await openTab(user, name);
    await screen.findByRole('listitem', { name: 'Joana Souza' });
    expect(requests.urls.filter((url) => /socioeconomic|documents|history/.test(url))).toEqual([]);
    requests.stop();
  });

  it('opens the tab a ?aba= link asks for, and loads health only then', async () => {
    const requests = trackRequests();
    renderRoutes(`${PATH}?aba=saude`);

    expect(await screen.findByText('Amendoim')).toBeVisible();
    expect(requests.urls.filter((url) => url.endsWith('/guardians'))).toEqual([]);
    requests.stop();
  });

  it('links back to "Atletas"', async () => {
    renderRoutes(PATH);
    await screen.findByRole('heading', { level: 1, name: 'Maria Souza' });

    const main = screen.getByRole('main');
    const back = within(main).getByRole('link', { name: 'Voltar aos atletas' });
    expect(back).toHaveAttribute('href', '/atletas');
    expect(back).toHaveClass('min-h-11');
  });

  it('shows "Atleta não encontrado" for an athlete the coach does not coach', async () => {
    server.use(
      http.get('*/api/athletes/:id', () =>
        HttpResponse.json(errorBody('not_found', 'Não encontrado.'), { status: 404 }),
      ),
    );
    renderRoutes(PATH);

    expect(await screen.findByText('Atleta não encontrado')).toBeVisible();
    expect(screen.queryByRole('tab')).not.toBeInTheDocument();
  });
});

const NO_ACCESS = 'Você não tem permissão para ver esta página.';
