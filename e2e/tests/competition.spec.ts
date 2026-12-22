import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { expect, test, type APIRequestContext, type Browser } from '@playwright/test';
import { adminStatePath, panel } from '../support/accounts.js';
import { addDays, shown, todayInRioVerde } from '../support/dates.js';
import { choose, openFromNav } from '../support/panel.js';
import {
  apiAs,
  clientAddress,
  expectJson,
  invitedCoach,
  minorWithGuardian,
  type Session,
} from '../support/setup.js';

const coachPassword = 'Treino-Treino-1';
const guardianPassword = 'Familia-Familia-1';
const pdf = fileURLToPath(new URL('../fixtures/documento.pdf', import.meta.url));

// Unique per run of this file: the mobile and desktop projects, and a reused database, never collide.
const run = randomUUID().slice(0, 8);
const address = clientAddress();
const today = todayInRioVerde();
const tomorrow = addDays(today, 1);

async function stateOf(api: APIRequestContext): Promise<Session> {
  const state = await api.storageState();
  await api.dispose();
  return state;
}

function saved(session: Session | null): Session {
  if (session === null) throw new Error('No saved session: an earlier test did not run.');
  return session;
}

/** A page that is already signed in. The login route allows ten tries a minute per address. */
async function signedIn(browser: Browser, session: Session | null, path = '/') {
  const context = await browser.newContext({
    extraHTTPHeaders: address,
    storageState: saved(session),
  });
  const page = await context.newPage();
  await page.goto(`${panel}${path}`);
  return page;
}

// One competition per run of this file: each step needs the one before it.
test.describe.configure({ mode: 'serial' });
test.describe('competition: from the convocation to the personal record', () => {
  const eventTitle = `Campeonato Goiano ${run}`;
  const groupName = `Equipe de pista ${run}`;
  const athleteName = `Dora Competidora ${run}`;
  const guardianName = `Marta Mãe ${run}`;
  const otherAthleteName = `Eva Outra ${run}`;

  let coachSession: Session | null = null;
  let guardianSession: Session | null = null;
  let otherGuardianSession: Session | null = null;
  let athleteId = '';
  let otherAthleteId = '';
  let eventId = '';

  test.beforeAll(async () => {
    const coach = await invitedCoach(address, {
      fullName: `Treinador Pista ${run}`,
      email: `treinador-pista-${run}@example.org`,
      password: coachPassword,
    });
    const group = await expectJson<{ id: string }>(
      await coach.post('/api/groups', { data: { name: groupName } }),
      201,
    );

    const family = await minorWithGuardian(address, {
      athleteName,
      guardianName,
      guardianEmail: `mae-pista-${run}@example.org`,
      guardianPassword,
    });
    athleteId = family.athleteId;
    guardianSession = await stateOf(family.session);
    await expectJson(
      await coach.post(`/api/groups/${group.id}/members`, { data: { athleteIds: [athleteId] } }),
      200,
    );
    coachSession = await stateOf(coach);

    // Another family, never in the group and never convoked.
    const other = await minorWithGuardian(address, {
      athleteName: otherAthleteName,
      guardianName: `Rita Responsável ${run}`,
      guardianEmail: `responsavel-outra-${run}@example.org`,
      guardianPassword,
    });
    otherAthleteId = other.athleteId;
    otherGuardianSession = await stateOf(other.session);
  });

  test('management creates an exclusive competition that needs a travel authorization', async ({
    browser,
  }) => {
    const page = await signedIn(browser, adminStatePath);
    await openFromNav(page, 'Eventos');
    // Scoped to the page header: an empty month also offers "Novo evento" in its empty state.
    await page
      .getByRole('group', { name: 'Eventos', exact: true })
      .getByRole('link', { name: 'Novo evento' })
      .click();
    await expect(page.getByRole('heading', { name: 'Novo evento', level: 1 })).toBeVisible();

    await page.getByLabel('Título', { exact: true }).fill(eventTitle);
    await choose(page.getByLabel('Tipo', { exact: true }), { label: 'Competição' });
    // The competition starts late today: the family can still answer (until it starts) and the
    // results are already open (from its first day), whatever the time of the run.
    await page.getByLabel('Data de início').fill(today);
    await page.getByLabel('Hora de início').fill('23:59');
    await page.getByLabel('Data de término').fill(tomorrow);
    await page.getByLabel('Hora de término').fill('01:00');
    await page.getByLabel('Local').fill('Estádio Olímpico');
    await page.getByLabel('Cidade').fill('Goiânia');
    await choose(page.getByLabel('UF'), { value: 'GO' });
    await page.getByLabel('Exclusivo', { exact: true }).check();
    await page.getByLabel('Exige autorização de viagem').check();
    await page.getByRole('button', { name: 'Criar evento' }).click();

    await expect(page).toHaveURL(/\/eventos\/[0-9a-f-]{36}$/);
    eventId = new URL(page.url()).pathname.split('/').at(-1) ?? '';
    await expect(page.getByRole('heading', { name: eventTitle, level: 1 })).toBeVisible();
    await expect(page.getByText('Exclusivo', { exact: true }).first()).toBeVisible();
    await expect(page.getByText('Exige autorização de viagem')).toBeVisible();
    await page.context().close();
  });

  test('a coach convokes the group and sets the discipline; the coach sees no checklist', async ({
    browser,
  }) => {
    const page = await signedIn(browser, coachSession, `/eventos/${eventId}?aba=participantes`);
    await page.getByRole('button', { name: 'Convocar' }).click();
    const convoke = page.getByRole('dialog', { name: 'Convocar' });
    await convoke.getByRole('checkbox', { name: new RegExp(groupName) }).check();
    await convoke.getByRole('button', { name: 'Convocar' }).click();
    await expect(convoke.getByRole('status')).toHaveText('1 atleta convocado.');
    await convoke.getByRole('button', { name: 'Concluir' }).click();
    await expect(convoke).toBeHidden();

    const card = page
      .getByRole('list', { name: 'Participantes' })
      .getByRole('listitem', { name: athleteName });
    await expect(card).toBeVisible();
    await expect(card).toContainText('Nenhuma prova');
    // Coaches never read the documents, the CBAt warnings or the authorization (M7-D3).
    await expect(card.getByText('Autorização', { exact: true })).toHaveCount(0);
    await expect(card.getByRole('button', { name: 'Ver autorização' })).toHaveCount(0);

    await card.getByRole('button', { name: 'Editar provas' }).click();
    const disciplines = page.getByRole('dialog', { name: `Provas de ${athleteName}` });
    await disciplines.getByLabel('Buscar prova').fill('100 m');
    await disciplines.getByRole('checkbox', { name: '100 m', exact: true }).check();
    await disciplines.getByRole('button', { name: 'Salvar' }).click();
    await expect(disciplines).toBeHidden();
    await expect(card).toContainText('100 m');
    await page.context().close();
  });

  test('the guardian sees the new convocation, answers "Vou" and uploads the signed term', async ({
    browser,
  }) => {
    const page = await signedIn(browser, guardianSession, `/minha-area/${athleteId}?aba=agenda`);
    const notice = page
      .getByRole('link')
      .filter({ hasText: eventTitle })
      .filter({ hasText: 'Nova convocação' });
    await expect(notice).toBeVisible();
    await notice.click();

    await expect(page).toHaveURL(new RegExp(`/eventos/${eventId}$`));
    await expect(page.getByRole('heading', { name: eventTitle, level: 1 })).toBeVisible();
    const athlete = page.getByRole('group', { name: athleteName, exact: true });
    await expect(athlete.getByText('Resposta: Sem resposta')).toBeVisible();
    await expect(athlete.getByText('Situação: Não enviada')).toBeVisible();

    await athlete.getByRole('button', { name: 'Vou', exact: true }).click();
    await expect(athlete.getByText('Resposta: Vou')).toBeVisible();

    await athlete.getByLabel('Enviar autorização assinada').setInputFiles(pdf);
    // The result is a toast, outside the athlete's block.
    await expect(
      page
        .getByRole('region', { name: 'Notificações' })
        .getByText('Autorização enviada. Ela aguarda a análise da fundação.'),
    ).toBeVisible();
    await expect(athlete.getByText('Situação: Aguardando análise')).toBeVisible();
    const version = athlete.getByRole('listitem', { name: 'Versão 1' });
    await expect(version).toContainText('Aguardando análise');
    await expect(version).toContainText('documento.pdf');
    await page.context().close();
  });

  test('management finds the authorization waiting and approves it', async ({ browser }) => {
    const page = await signedIn(browser, adminStatePath, '/eventos');
    const listed = page.getByRole('listitem', { name: eventTitle });
    await expect(listed).toContainText('1 autorização para analisar');
    await listed.getByRole('link', { name: eventTitle }).click();

    await page.getByRole('tab', { name: 'Participantes' }).click();
    const card = page
      .getByRole('list', { name: 'Participantes' })
      .getByRole('listitem', { name: athleteName });
    await expect(card.getByText('Resposta:')).toBeVisible();
    await expect(card.getByRole('button', { name: 'Vou', exact: true })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(card.getByText('Aguardando análise', { exact: true })).toBeVisible();

    await card.getByRole('button', { name: 'Ver autorização' }).click();
    const dialog = page.getByRole('dialog', { name: `Autorização de viagem de ${athleteName}` });
    await expect(dialog.getByRole('listitem', { name: 'Versão 1' })).toContainText('documento.pdf');
    await dialog.getByRole('button', { name: 'Aprovar' }).click();
    await expect(
      page.getByRole('region', { name: 'Notificações' }).getByText('Autorização aprovada.'),
    ).toBeVisible();
    await expect(dialog.getByRole('listitem', { name: 'Versão 1' })).toContainText('Aprovado');
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(card.getByText('Aprovado', { exact: true })).toBeVisible();

    // Nothing waits for review any more.
    await page.goto(`${panel}/eventos`);
    await expect(page.getByRole('listitem', { name: eventTitle })).toBeVisible();
    await expect(page.getByRole('listitem', { name: eventTitle })).not.toContainText(
      'para analisar',
    );
    await page.context().close();
  });

  test('a coach records the result of the athlete', async ({ browser }) => {
    const page = await signedIn(browser, coachSession, `/eventos/${eventId}?aba=resultados`);
    await expect(page.getByText('Nenhum resultado lançado ainda.')).toBeVisible();
    await page.getByRole('button', { name: 'Lançar resultado' }).click();
    const dialog = page.getByRole('dialog', { name: 'Lançar resultado' });
    await choose(dialog.getByLabel('Atleta', { exact: true }), { label: athleteName });
    // The discipline the coach set on the participation is the one offered first.
    await expect(dialog.getByLabel('Prova', { exact: true })).toHaveText('100 m');
    await choose(dialog.getByLabel('Fase', { exact: true }), { label: 'Prova única' });
    // The day of the result starts on the first day of the event (the calendar greys out the
    // days around the event: that is covered by the unit tests, on fixed dates).
    await expect(dialog.getByLabel('Data da prova', { exact: true })).toHaveValue(shown(today));
    await dialog.getByLabel('Marca', { exact: true }).fill('12"34');
    await dialog.getByLabel('Colocação', { exact: true }).fill('1');
    await choose(dialog.getByLabel('Cronometragem', { exact: true }), { label: 'Eletrônica' });
    await dialog.getByRole('button', { name: 'Salvar' }).click();
    await expect(dialog).toBeHidden();

    const row = page
      .getByRole('list', { name: '100 m · Prova única' })
      .getByRole('listitem', { name: athleteName });
    await expect(row).toContainText('12"34');
    await expect(row).toContainText('1º');
    await expect(row).toContainText('Eletrônica');
    await expect(row).toContainText('Medalha de ouro');
    // The event lasts two days, so the row says on which one it happened.
    await expect(row).toContainText(today.split('-').reverse().join('/'));
    await page.context().close();
  });

  test('the guardian sees the approval and the result, which only the staff can change', async ({
    browser,
  }) => {
    const page = await signedIn(browser, guardianSession, `/eventos/${eventId}`);
    const athlete = page.getByRole('group', { name: athleteName, exact: true });
    await expect(athlete.getByText('Situação: Aprovado')).toBeVisible();

    const results = athlete.getByRole('region', { name: 'Resultados do atleta' });
    const row = results.getByRole('listitem', { name: '100 m · Prova única' });
    await expect(row).toContainText('12"34');
    // A row the staff entered is not the family's to edit (M7-D18).
    await expect(row.getByRole('button', { name: 'Editar' })).toHaveCount(0);
    await expect(row.getByRole('button', { name: 'Excluir' })).toHaveCount(0);
    await expect(results.getByRole('button', { name: 'Lançar meu resultado' })).toBeVisible();
    await page.context().close();
  });

  test('the profile shows the record and the speed of the competition', async ({ browser }) => {
    const page = await signedIn(browser, guardianSession, `/minha-area/${athleteId}`);
    await page.getByRole('tab', { name: 'Marcas' }).click();

    // 100 m in 12"34 is 29,2 km/h on average.
    const speed = page.getByRole('region', { name: 'Velocidade mais rápida' });
    await expect(speed).toContainText('29,2 km/h');
    await expect(speed).toContainText('100 m em 12"34');

    const records = page.getByRole('region', { name: 'Todos os recordes' });
    const record = records
      .getByRole('listitem')
      .filter({ has: page.getByRole('heading', { name: '100 m', exact: true }) });
    await expect(record).toHaveCount(1);
    await expect(record).toContainText('12"34');
    await expect(record).toContainText(`Competição: ${eventTitle}`);
    // Electronic timing: no "Manual" label.
    await expect(record).not.toContainText('Manual');

    // "Só competições" keeps it: it comes from a competition.
    await page.getByLabel('Só competições').check();
    await expect(record).toHaveCount(1);
    await expect(record).toContainText('12"34');
    await page.context().close();
  });

  test('another family gets 404 for the event, in the panel and in the API', async ({
    browser,
  }) => {
    const page = await signedIn(browser, otherGuardianSession, `/eventos/${eventId}`);
    await expect(page.getByText('Evento não encontrado.')).toBeVisible();
    await expect(page.getByRole('heading', { name: eventTitle })).toHaveCount(0);
    await page.context().close();

    // What the coach sees: the participation behind the athlete's authorization.
    const coach = await apiAs(address, saved(coachSession));
    const { participants } = await expectJson<{
      participants: { participationId: string; name: string }[];
    }>(await coach.get(`/api/events/${eventId}/participations`), 200);
    await coach.dispose();
    const participation = participants.find((row) => row.name === athleteName);
    if (participation === undefined) throw new Error('The convoked athlete is not listed.');

    const other = await apiAs(address, saved(otherGuardianSession));
    for (const path of [
      `/api/events/${eventId}`,
      `/api/events/${eventId}/results`,
      `/api/participations/${participation.participationId}/travel-authorizations`,
    ]) {
      const response = await other.get(path);
      expect(response.status(), `${path}: ${await response.text()}`).toBe(404);
    }
    // The event is absent from their athlete's agenda too.
    const agenda = await expectJson<{ events: { title: string }[] }>(
      await other.get(`/api/athletes/${otherAthleteId}/events`, {
        params: { from: today, to: tomorrow },
      }),
      200,
    );
    await other.dispose();
    expect(agenda.events.map(({ title }) => title)).not.toContain(eventTitle);
  });
});
