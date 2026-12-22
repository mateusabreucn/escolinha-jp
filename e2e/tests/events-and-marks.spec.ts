import { randomUUID } from 'node:crypto';
import { expect, test, type APIRequestContext, type Browser, type Page } from '@playwright/test';
import { adminStatePath, panel } from '../support/accounts.js';
import { addDays, shown, todayInRioVerde } from '../support/dates.js';
import { choose, openFromNav } from '../support/panel.js';
import {
  apiAs,
  athleteWithLogin,
  athleteWithoutLogin,
  clientAddress,
  expectJson,
  invitedCoach,
  type Session,
} from '../support/setup.js';

const coachPassword = 'Treino-Treino-1';
const athletePassword = 'Atleta-Atleta-1';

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

/**
 * The service worker serves the panel while the network is down. It takes the page over only after
 * the first visit, so the offline steps wait until it has.
 */
async function waitForServiceWorker(page: Page) {
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await expect
    .poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null))
    .toBe(true);
}

const waiting = (count: number) =>
  count === 1 ? '1 marcação aguardando internet' : `${count} marcações aguardando internet`;

// One event per run of this file: each step needs the one before it.
test.describe.configure({ mode: 'serial' });
test.describe("open event that counts for attendance: join, offline roll call, the athlete's month", () => {
  const eventTitle = `Confraternização de fim de ano ${run}`;
  const athleteName = `Ana Evento ${run}`;
  const otherName = `Bia Fora ${run}`;

  let coachSession: Session | null = null;
  let athleteSession: Session | null = null;
  let athleteId = '';
  let eventId = '';

  test.beforeAll(async () => {
    const coach = await invitedCoach(address, {
      fullName: `Treinador Evento ${run}`,
      email: `treinador-evento-${run}@example.org`,
      password: coachPassword,
    });
    coachSession = await stateOf(coach);

    const athlete = await athleteWithLogin(address, {
      fullName: athleteName,
      email: `atleta-evento-${run}@example.org`,
      password: athletePassword,
    });
    athleteId = athlete.athleteId;
    athleteSession = await stateOf(athlete.session);

    // On the roster but never joining: the roll call must not list them.
    await athleteWithoutLogin(address, otherName);
  });

  test('management creates an open event that counts for attendance', async ({ browser }) => {
    const page = await signedIn(browser, adminStatePath);
    await openFromNav(page, 'Eventos');
    // Scoped to the page header: an empty month also offers "Novo evento" in its empty state.
    await page
      .getByRole('group', { name: 'Eventos', exact: true })
      .getByRole('link', { name: 'Novo evento' })
      .click();
    await expect(page.getByRole('heading', { name: 'Novo evento', level: 1 })).toBeVisible();

    await page.getByLabel('Título', { exact: true }).fill(eventTitle);
    await choose(page.getByLabel('Tipo', { exact: true }), { label: 'Evento da fundação' });
    // The event starts late today: the athlete can still join, and today's roll call is already
    // open (it opens on the event's first day, not at its hour).
    await page.getByLabel('Data de início').fill(today);
    await page.getByLabel('Hora de início').fill('23:59');
    await page.getByLabel('Data de término').fill(tomorrow);
    await page.getByLabel('Hora de término').fill('01:00');
    await page.getByLabel('Local').fill('Pista da escolinha');
    await page.getByLabel('Aberto', { exact: true }).check();
    await page.getByLabel('Conta na frequência').check();
    await page.getByRole('button', { name: 'Criar evento' }).click();

    await expect(page).toHaveURL(/\/eventos\/[0-9a-f-]{36}$/);
    eventId = new URL(page.url()).pathname.split('/').at(-1) ?? '';
    await expect(page.getByRole('heading', { name: eventTitle, level: 1 })).toBeVisible();
    await expect(page.getByText('Aberto', { exact: true }).first()).toBeVisible();
    // The roll call tab exists only on an event that counts for attendance.
    await expect(page.getByRole('tab', { name: 'Chamada' })).toBeVisible();
    await page.context().close();
  });

  test('the athlete sees the open event in the agenda and joins it', async ({ browser }) => {
    const page = await signedIn(browser, athleteSession, `/minha-area/${athleteId}?aba=agenda`);
    const card = page.getByRole('listitem').filter({ hasText: eventTitle });
    await expect(card).toBeVisible();
    await card.getByRole('button', { name: `Participar de ${eventTitle}` }).click();

    await expect(card.getByText('Vou', { exact: true })).toBeVisible();
    await expect(card.getByRole('button', { name: /^Participar de / })).toHaveCount(0);
    await page.reload();
    await expect(card.getByText('Vou', { exact: true })).toBeVisible();
    await page.context().close();
  });

  test('the coach takes the roll call offline and it syncs when the internet is back', async ({
    browser,
  }) => {
    const page = await signedIn(browser, coachSession, `/eventos/${eventId}?aba=chamada`);
    // The second day has not come yet; today's roll call is open.
    await expect(page.getByText('A chamada abre no dia do evento.')).toBeVisible();
    await page.getByRole('link', { name: 'Fazer chamada' }).click();

    await expect(page).toHaveURL(new RegExp(`/chamada/evento/${eventId}/${today}$`));
    await expect(page.getByRole('heading', { name: 'Chamada' })).toBeVisible();
    await expect(page.getByText(eventTitle)).toBeVisible();
    const list = page.getByRole('list', { name: 'Atletas da chamada' });
    const row = list.getByRole('listitem', { name: athleteName });
    // Who joined, and nobody else.
    await expect(row).toBeVisible();
    await expect(list.getByRole('listitem')).toHaveCount(1);
    await expect(page.getByText(otherName)).toHaveCount(0);
    await waitForServiceWorker(page);

    const context = page.context();
    await context.setOffline(true);
    await row.getByRole('button', { name: 'Presente', exact: true }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Sem internet' })).toHaveText(
      'Sem internet: as marcações ficam guardadas neste aparelho',
    );
    await expect(page.getByRole('link', { name: waiting(1) })).toBeVisible();
    await expect(row).toContainText('pendente');

    await context.setOffline(false);
    await expect(page.getByText('Salvo', { exact: true })).toBeVisible();
    await expect(page.getByRole('link', { name: /aguardando internet/ })).toHaveCount(0);
    await expect(row).not.toContainText('pendente');

    // What the server kept, read with the coach's own session.
    const api = await apiAs(address, saved(coachSession));
    const stored = await expectJson<{
      days: { date: string; session: { marked: number; expected: number } | null }[];
    }>(await api.get(`/api/events/${eventId}/attendance`), 200);
    await api.dispose();
    expect(stored.days.map(({ date }) => date)).toEqual([today, tomorrow]);
    expect(stored.days[0]?.session).toMatchObject({ marked: 1, expected: 1 });
    expect(stored.days[1]?.session).toBeNull();
    await context.close();
  });

  test("the athlete's month shows the event as a present day", async ({ browser }) => {
    const page = await signedIn(browser, athleteSession, `/minha-area/${athleteId}`);
    await page.getByRole('tab', { name: 'Frequência' }).click();
    await expect(page.getByText('de frequência no mês')).toBeVisible();
    await expect(page.getByText('100%', { exact: true })).toBeVisible();

    const day = page
      .getByRole('list', { name: 'Dias do mês' })
      // A day's heading reads "quarta-feira, 09/12"; the sessions inside it are nameless items.
      .getByRole('listitem', { name: /, \d{2}\/\d{2}$/ });
    await expect(day).toHaveCount(1);
    await expect(day).toContainText(eventTitle);
    // The line names the kind of event where a training names its group and hours.
    await expect(day).toContainText('Evento da fundação');
    await expect(day.getByRole('group', { name: 'Situação do dia' })).toHaveText('Presente');
    await page.context().close();
  });
});

test.describe('training item linked to 100 m: the athlete answers and the record and speed card appear', () => {
  const groupName = `Velocistas ${run}`;
  const trainingTitle = `Tiros de 100 m ${run}`;
  const exercise = `Tiro rápido ${run}`;
  const athleteName = `Caio Velocista ${run}`;

  let coachSession: Session | null = null;
  let athleteSession: Session | null = null;
  let athleteId = '';
  let assignmentId = '';

  test.beforeAll(async () => {
    const coach = await invitedCoach(address, {
      fullName: `Treinador Tiros ${run}`,
      email: `treinador-tiros-${run}@example.org`,
      password: coachPassword,
    });
    const group = await expectJson<{ id: string }>(
      await coach.post('/api/groups', { data: { name: groupName } }),
      201,
    );
    const athlete = await athleteWithLogin(address, {
      fullName: athleteName,
      email: `atleta-tiros-${run}@example.org`,
      password: athletePassword,
    });
    athleteId = athlete.athleteId;
    athleteSession = await stateOf(athlete.session);
    await expectJson(
      await coach.post(`/api/groups/${group.id}/members`, { data: { athleteIds: [athleteId] } }),
      200,
    );
    coachSession = await stateOf(coach);
  });

  test('the coach links the item to the 100 m discipline and gives the training to the group', async ({
    browser,
  }) => {
    const page = await signedIn(browser, coachSession);
    await openFromNav(page, 'Treinos');
    await page.getByRole('link', { name: 'Novo treino' }).click();
    await page.getByLabel('Título', { exact: true }).fill(trainingTitle);
    await page.getByRole('button', { name: 'Adicionar item em Parte principal' }).click();
    const sheet = page.getByRole('dialog', { name: 'Novo item em Parte principal' });
    await sheet.getByLabel('Exercício').fill(exercise);
    await sheet.getByLabel('Séries').fill('1');
    await sheet.getByLabel('Distância').fill('100 m');
    await sheet.getByLabel('Registrar resultado').check();
    await choose(sheet.getByLabel('O que medir'), { label: 'Tempo' });

    // The distance gives one exact suggestion, which only counts once the coach confirms it.
    await expect(sheet.getByText('Sugestão: 100 m — confirmar?')).toBeVisible();
    await sheet.getByRole('button', { name: 'Confirmar prova' }).click();
    await expect(sheet.getByLabel('Prova (para recordes)')).toHaveText('100 m');
    await sheet.getByRole('button', { name: 'Adicionar item' }).click();
    await expect(sheet).toBeHidden();
    await page.getByRole('button', { name: 'Criar treino' }).click();
    await expect(page.getByRole('heading', { name: 'Editar treino' })).toBeVisible();

    await page.getByRole('button', { name: 'Atribuir', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Atribuir treino' });
    await choose(dialog.getByLabel('Grupo', { exact: true }), { label: groupName });
    await expect(dialog.getByLabel('Data')).toHaveValue(shown(today));
    await dialog.getByRole('button', { name: 'Atribuir', exact: true }).click();
    await expect(dialog).toBeHidden();
    await page.getByRole('link', { name: 'Abrir o treino agendado' }).click();
    await expect(page).toHaveURL(/\/atribuicoes\/[0-9a-f-]{36}$/);
    assignmentId = new URL(page.url()).pathname.split('/').at(-1) ?? '';
    await page.context().close();
  });

  test('before the answer, the athlete has no marks', async ({ browser }) => {
    const page = await signedIn(browser, athleteSession, `/minha-area/${athleteId}`);
    await page.getByRole('tab', { name: 'Marcas' }).click();
    await expect(
      page.getByText('Ainda não há marcas de corrida para calcular a velocidade.'),
    ).toBeVisible();
    await expect(page.getByText('Nenhum recorde ainda.')).toBeVisible();
    await page.context().close();
  });

  test('the athlete answers the training with a time', async ({ browser }) => {
    const page = await signedIn(browser, athleteSession, `/minha-area/${athleteId}?aba=agenda`);
    await page.getByRole('link', { name: new RegExp(trainingTitle) }).click();
    await page.getByRole('radio', { name: 'Feito', exact: true }).check();
    await page.getByRole('group', { name: exercise }).getByLabel('Repetição 1').fill('13"1');
    const sent = page.waitForResponse(
      (response) =>
        response.request().method() === 'PUT' &&
        response.url().endsWith(`/api/assignments/${assignmentId}/feedback/${athleteId}`),
    );
    await page.getByRole('button', { name: 'Enviar resposta' }).click();
    expect((await sent).status()).toBe(200);
    await expect(page.getByText('Resposta enviada.')).toBeVisible();
    await page.context().close();
  });

  test('the speed card and the 100 m record show the training mark', async ({ browser }) => {
    const page = await signedIn(browser, athleteSession, `/minha-area/${athleteId}`);
    await page.getByRole('tab', { name: 'Marcas' }).click();

    // 100 m in 13"10 is 27,5 km/h on average.
    const speed = page.getByRole('region', { name: 'Velocidade mais rápida' });
    await expect(speed).toContainText('27,5 km/h');
    await expect(speed).toContainText('100 m em 13"10');

    const records = page.getByRole('region', { name: 'Todos os recordes' });
    const record = records.getByRole('listitem').filter({ hasText: '100 m' });
    await expect(record).toHaveCount(1);
    await expect(record).toContainText('13"10');
    await expect(record).toContainText(`Treino: ${trainingTitle}`);
    // Hand-timed in training, and said so.
    await expect(record).toContainText('Manual');
    await page.context().close();
  });
});
