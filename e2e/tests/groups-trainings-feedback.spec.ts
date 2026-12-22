import { randomUUID } from 'node:crypto';
import {
  expect,
  test,
  type APIRequestContext,
  type Browser,
  type BrowserContextOptions,
  type Page,
} from '@playwright/test';
import { panel } from '../support/accounts.js';
import { shown, todayInRioVerde } from '../support/dates.js';
import { choose, openFromNav } from '../support/panel.js';
import { athleteWithLogin, clientAddress, expectJson, invitedCoach } from '../support/setup.js';

const coachPassword = 'Treino-Treino-1';
const athletePassword = 'Atleta-Atleta-1';

// Unique per run of this file: the mobile and desktop projects, and a reused database, never collide.
const run = randomUUID().slice(0, 8);
const address = clientAddress();
const coachName = `Treinador Semana ${run}`;
const athleteName = `Ana Pista ${run}`;
const excludedName = `Bia Fora ${run}`;
const athleteEmail = `atleta-${run}@example.org`;
const excludedEmail = `excluida-${run}@example.org`;
const groupName = `Velocidade ${run}`;
const trainingTitle = `Tiros ${run}`;
const exercise = `Tiro de 80 m ${run}`;
const commentText = `Boa evolução na segunda repetição ${run}`;

type Session = NonNullable<BrowserContextOptions['storageState']>;

let coachSession: Session | null = null;
let otherCoachSession: Session | null = null;
let athleteSession: Session | null = null;
let excludedSession: Session | null = null;
let athleteId = '';
let excludedId = '';
let assignmentId = '';

async function stateOf(api: APIRequestContext): Promise<Session> {
  const state = await api.storageState();
  await api.dispose();
  return state;
}

async function newPage(browser: Browser, session: Session | null = null): Promise<Page> {
  const context = await browser.newContext({
    extraHTTPHeaders: address,
    ...(session !== null && { storageState: session }),
  });
  return context.newPage();
}

/** A page that is already signed in. The login route allows ten tries a minute per address. */
async function signedIn(browser: Browser, session: Session | null, path = '/') {
  if (session === null) throw new Error('No saved session: an earlier test did not run.');
  const page = await newPage(browser, session);
  await page.goto(`${panel}${path}`);
  return page;
}

/** A pattern that finds this text, whatever characters the API wrote in it. */
const containing = (text: string) => new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));

const agendaTab = (id: string) => `/minha-area/${id}?aba=agenda`;

const marksOf = (page: Page) => page.getByRole('group', { name: exercise });

const mark = (page: Page, repetition: number) =>
  marksOf(page).getByLabel(`Repetição ${repetition}`);

/** The answer's `PUT`, to read what the real API said about it. */
const answerSent = (page: Page) =>
  page.waitForResponse(
    (response) =>
      response.request().method() === 'PUT' &&
      response.url().endsWith(`/api/assignments/${assignmentId}/feedback/${athleteId}`),
  );

const trainingCard = (page: Page) => page.getByRole('link', { name: trainingTitle });

// One group per run of this file: each step needs the one before it.
test.describe.configure({ mode: 'serial' });
test.describe('group, training, answer and comment', () => {
  test.beforeAll(async () => {
    const coach = await invitedCoach(address, {
      fullName: coachName,
      email: `treinador-semana-${run}@example.org`,
      password: coachPassword,
    });
    coachSession = await stateOf(coach);

    // The coach of another group, who has nothing to do with the athlete.
    const other = await invitedCoach(address, {
      fullName: `Treinador Vizinho ${run}`,
      email: `treinador-vizinho-${run}@example.org`,
      password: coachPassword,
    });
    await expectJson(await other.post('/api/groups', { data: { name: `Saltos ${run}` } }), 201);
    otherCoachSession = await stateOf(other);

    const athlete = await athleteWithLogin(address, {
      fullName: athleteName,
      email: athleteEmail,
      password: athletePassword,
    });
    athleteId = athlete.athleteId;
    // The athlete logs in on the screen, in the flow itself.
    await athlete.session.dispose();

    const excluded = await athleteWithLogin(address, {
      fullName: excludedName,
      email: excludedEmail,
      password: athletePassword,
    });
    excludedId = excluded.athleteId;
    excludedSession = await stateOf(excluded.session);
  });

  test('the coach creates a group and adds the athletes through the picker', async ({
    browser,
  }) => {
    const page = await signedIn(browser, coachSession);
    await openFromNav(page, 'Grupos');
    await page.getByRole('button', { name: 'Novo grupo' }).click();
    const form = page.getByRole('dialog', { name: 'Novo grupo' });
    await form.getByLabel('Nome do grupo').fill(groupName);
    await form.getByRole('button', { name: 'Criar grupo' }).click();
    await expect(page.getByRole('heading', { name: groupName })).toBeVisible();

    await page.getByRole('button', { name: 'Adicionar atletas' }).click();
    const picker = page.getByRole('dialog', { name: 'Adicionar atletas' });
    for (const name of [athleteName, excludedName]) {
      await picker.getByLabel('Buscar por nome').fill(name);
      await picker.getByRole('checkbox', { name }).check();
    }
    await picker.getByRole('button', { name: 'Adicionar 2 atletas' }).click();
    const outcome = picker.getByRole('list', { name: 'Resultado' });
    await expect(outcome.getByRole('listitem', { name: athleteName })).toContainText('Adicionado');
    await picker.getByRole('button', { name: 'Concluir' }).click();

    const roster = page.getByRole('table', { name: 'Atletas do grupo' });
    await expect(roster.getByRole('row', { name: athleteName })).toBeVisible();
    await expect(roster.getByRole('row', { name: excludedName })).toBeVisible();
    await page.context().close();
  });

  test('the coach writes a training with a recorded item and gives it to the group today', async ({
    browser,
  }) => {
    const page = await signedIn(browser, coachSession);
    await openFromNav(page, 'Treinos');
    await page.getByRole('link', { name: 'Novo treino' }).click();
    await expect(page.getByRole('heading', { name: 'Novo treino' })).toBeVisible();
    await page.getByLabel('Título', { exact: true }).fill(trainingTitle);
    await page.getByRole('button', { name: 'Adicionar item em Parte principal' }).click();
    const sheet = page.getByRole('dialog', { name: 'Novo item em Parte principal' });
    await sheet.getByLabel('Exercício').fill(exercise);
    await sheet.getByLabel('Séries').fill('3');
    await sheet.getByLabel('Registrar resultado').check();
    await choose(sheet.getByLabel('O que medir'), { label: 'Tempo' });
    await sheet.getByRole('button', { name: 'Adicionar item' }).click();
    await expect(sheet).toBeHidden();
    await page.getByRole('button', { name: 'Criar treino' }).click();
    await expect(page.getByRole('heading', { name: 'Editar treino' })).toBeVisible();

    await page.getByRole('button', { name: 'Atribuir', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Atribuir treino' });
    await choose(dialog.getByLabel('Grupo', { exact: true }), { label: groupName });
    // The dialog proposes today in Rio Verde.
    await expect(dialog.getByLabel('Data')).toHaveValue(shown(todayInRioVerde()));
    await dialog.getByRole('button', { name: 'Atribuir', exact: true }).click();
    await expect(dialog).toBeHidden();
    await page.getByRole('link', { name: 'Abrir o treino agendado' }).click();
    await expect(page).toHaveURL(/\/atribuicoes\/[0-9a-f-]{36}$/);
    assignmentId = new URL(page.url()).pathname.split('/').at(-1) ?? '';

    await expect(page.getByRole('heading', { name: trainingTitle })).toBeVisible();
    await expect(page.getByText('0/2 respostas').first()).toBeVisible();
    await page.context().close();
  });

  test('an excluded athlete no longer sees the training', async ({ browser }) => {
    const athlete = await signedIn(browser, excludedSession, agendaTab(excludedId));
    // Seen before the exclusion, so its absence afterwards means something.
    await expect(trainingCard(athlete)).toBeVisible();

    const coach = await signedIn(browser, coachSession, `/atribuicoes/${assignmentId}`);
    const reached = coach.getByRole('list', { name: 'Atletas do treino' });
    await reached
      .getByRole('listitem', { name: excludedName })
      .getByRole('button', { name: 'Excluir do treino' })
      .click();
    const dialog = coach.getByRole('dialog', { name: `Excluir ${excludedName} deste treino?` });
    await dialog.getByRole('button', { name: 'Excluir do treino' }).click();
    await expect(dialog).toBeHidden();
    await expect(
      coach.getByRole('list', { name: 'Excluídos' }).getByRole('listitem', { name: excludedName }),
    ).toBeVisible();
    // The week may still list open events other specs created (open events reach every athlete),
    // so the proof is the week's answer, not an empty agenda: no training in it.
    const week = athlete.waitForResponse((response) =>
      response.url().includes(`/api/athletes/${excludedId}/week`),
    );
    await athlete.reload();
    const { assignments } = await expectJson<{ assignments: unknown[] }>(await week, 200);
    expect(assignments).toEqual([]);
    await expect(athlete.getByRole('navigation', { name: 'Semana' })).toBeVisible();
    await expect(trainingCard(athlete)).toHaveCount(0);
    await athlete.goto(`${panel}${agendaTab(excludedId)}&treino=${assignmentId}`);
    await expect(athlete.getByText('Este treino não está nesta semana.')).toBeVisible();

    // And the coach's screen counts only who the training still reaches.
    await expect(reached.getByRole('listitem', { name: excludedName })).toHaveCount(0);
    await expect(coach.getByText('0/1 respostas').first()).toBeVisible();
    await coach.context().close();
    await athlete.context().close();
  });

  test('the athlete logs in, sees the training as new and answers with marks', async ({
    browser,
  }) => {
    const page = await newPage(browser);
    await page.goto(`${panel}/entrar`);
    await page.getByLabel('E-mail').fill(athleteEmail);
    await page.getByLabel('Senha', { exact: true }).fill(athletePassword);
    await page.getByRole('button', { name: 'Entrar' }).click();
    await expect(page).toHaveURL(new RegExp(`/minha-area/${athleteId}`));

    const tab = page.getByRole('tab', { name: /^Agenda/ });
    await expect(tab).toHaveAccessibleName('Agenda 1 novidade');
    await tab.click();
    await expect(trainingCard(page).getByText('Novo', { exact: true })).toBeVisible();
    await trainingCard(page).click();

    // Opening the training tells the API it was seen: the tab's count goes away, and so does
    // "Novo" on its card once the athlete is back at the week.
    await expect(tab).toHaveAccessibleName('Agenda');
    await page.getByRole('link', { name: 'Voltar à semana' }).click();
    await expect(trainingCard(page)).toBeVisible();
    await expect(trainingCard(page).getByText('Novo', { exact: true })).toHaveCount(0);
    await trainingCard(page).click();

    await page.getByRole('radio', { name: 'Feito', exact: true }).check();
    await mark(page, 1).fill('12"5');
    // Not the first repetition, so a refusal placed on the wrong field shows.
    await mark(page, 2).fill('doze');
    const refusal = answerSent(page);
    await page.getByRole('button', { name: 'Enviar resposta' }).click();
    const refused = await refusal;
    // The real API's refusal: the panel finds the field in the text of this message.
    const { error } = await expectJson<{ error: { code: string; message: string } }>(refused, 400);
    expect(error.code).toBe('invalid_mark');
    expect(error.message).toContain(`"${exercise}", repetição 2.`);

    await expect(mark(page, 2)).toHaveAttribute('aria-invalid', 'true');
    await expect(mark(page, 2)).toHaveAccessibleDescription(containing(error.message));
    await expect(mark(page, 2)).toBeFocused();
    for (const repetition of [1, 3]) {
      await expect(mark(page, repetition)).not.toHaveAttribute('aria-invalid');
      await expect(mark(page, repetition)).not.toHaveAccessibleDescription(/Marca inválida/);
    }
    // Said once, under the exercise, and not as a general failure of the form as well.
    await expect(page.getByRole('alert')).toHaveText(error.message);

    await mark(page, 2).fill('12,8');
    await expect(mark(page, 2)).not.toHaveAttribute('aria-invalid');
    const sent = answerSent(page);
    await page.getByRole('button', { name: 'Enviar resposta' }).click();
    expect((await sent).status()).toBe(200);
    await expect(page.getByText('Resposta enviada.')).toBeVisible();

    await page.reload();
    await expect(page.getByRole('button', { name: 'Atualizar resposta' })).toBeVisible();
    await expect(mark(page, 1)).toHaveValue('12"5');
    await expect(mark(page, 2)).toHaveValue('12,8');
    await expect(mark(page, 3)).toHaveValue('');
    athleteSession = await page.context().storageState();
    await page.context().close();
  });

  test('the coach reads the answer in "Minha semana" and comments', async ({ browser }) => {
    const page = await signedIn(browser, coachSession);
    await openFromNav(page, 'Minha semana');
    await expect(trainingCard(page).getByText('1/1 respostas')).toBeVisible();
    await trainingCard(page).click();

    const answer = page.getByRole('list', { name: 'Respostas' }).getByRole('listitem', {
      name: athleteName,
    });
    const marks = answer.getByRole('list', { name: `Marcas em ${exercise}` });
    await expect(marks.getByRole('listitem')).toHaveText([
      'Repetição 1: 12"50',
      'Repetição 2: 12"80',
    ]);
    await answer.getByRole('button', { name: 'Comentários' }).click();
    await answer.getByLabel('Escreva um comentário').fill(commentText);
    await answer.getByRole('button', { name: 'Enviar comentário' }).click();
    await expect(answer.getByRole('list', { name: 'Comentários' })).toContainText(commentText);
    await expect(answer.getByLabel('Escreva um comentário')).toHaveValue('');
    await page.context().close();
  });

  test('the athlete reads the comment and can still change the answer', async ({ browser }) => {
    const page = await signedIn(browser, athleteSession, agendaTab(athleteId));
    await expect(trainingCard(page)).toContainText('1 comentário novo');
    await trainingCard(page).click();
    const comment = page
      .getByRole('list', { name: 'Comentários' })
      .getByRole('listitem')
      .filter({ hasText: commentText });
    await expect(comment).toContainText(coachName);

    // No lock after the coach's comment.
    await mark(page, 3).fill('13"1');
    const sent = answerSent(page);
    await page.getByRole('button', { name: 'Atualizar resposta' }).click();
    expect((await sent).status()).toBe(200);
    await expect(page.getByText('Resposta enviada.')).toBeVisible();
    await page.reload();
    await expect(mark(page, 1)).toHaveValue('12"5');
    await expect(mark(page, 2)).toHaveValue('12,8');
    await expect(mark(page, 3)).toHaveValue('13"1');
    await expect(comment).toBeVisible();
    await page.context().close();
  });

  test('a coach of another group gets 404 on the athlete profile', async ({ browser }) => {
    const profile = (page: Page) =>
      page.waitForResponse((response) => response.url().endsWith(`/api/athletes/${athleteId}`));

    // The athlete's own coach opens it, so the 404 below is about who asks.
    const own = await signedIn(browser, coachSession, `/atletas/${athleteId}`);
    await expect(own.getByRole('heading', { name: athleteName })).toBeVisible();
    await own.context().close();

    const page = await signedIn(browser, otherCoachSession);
    const asked = profile(page);
    await page.goto(`${panel}/atletas/${athleteId}`);
    expect((await asked).status()).toBe(404);
    await expect(page.getByRole('alert')).toHaveText('Atleta não encontrado');
    await expect(page.getByText(athleteName)).toHaveCount(0);
    await page.context().close();
  });

  test('a second coach opens the training the first one personalized, from the exclusion row', async ({
    browser,
  }) => {
    // A new date, with nobody answering: the athlete can be taken off it.
    const first = await signedIn(browser, coachSession, `/atribuicoes/${assignmentId}`);
    await first.getByRole('button', { name: 'Atribuir de novo' }).click();
    const again = first.getByRole('dialog', { name: 'Atribuir de novo' });
    await expect(again.getByLabel('Grupo', { exact: true })).toHaveAttribute('value', /.+/);
    await again.getByRole('button', { name: 'Atribuir', exact: true }).click();
    await expect(first).not.toHaveURL(new RegExp(assignmentId));
    await expect(first).toHaveURL(/\/atribuicoes\/[0-9a-f-]{36}$/);
    const nextPath = new URL(first.url()).pathname;

    await first
      .getByRole('list', { name: 'Atletas do treino' })
      .getByRole('listitem', { name: excludedName })
      .getByRole('button', { name: 'Personalizar para este atleta' })
      .click();
    await first
      .getByRole('dialog', { name: `Personalizar o treino para ${excludedName}?` })
      .getByRole('button', { name: 'Personalizar', exact: true })
      .click();
    await expect(first).toHaveURL(/\/treinos\/[0-9a-f-]{36}$/);
    await first.context().close();

    const secondAddress = clientAddress();
    const secondCoach = await invitedCoach(secondAddress, {
      fullName: `Treinadora Parceira ${run}`,
      email: `treinadora-parceira-${run}@example.org`,
      password: coachPassword,
    });
    const page = await signedIn(browser, await stateOf(secondCoach));
    await openFromNav(page, 'Grupos');
    await page.getByRole('link', { name: containing(groupName) }).click();
    await page.getByRole('button', { name: 'Assumir grupo' }).click();
    await expect(page.getByText('Você agora é treinador(a) deste grupo.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Assumir grupo' })).toHaveCount(0);

    await page.goto(`${panel}${nextPath}`);
    const row = page
      .getByRole('list', { name: 'Excluídos' })
      .getByRole('listitem', { name: excludedName });
    await expect(row).toContainText('Para restaurar, exclua antes o treino personalizado.');
    await expect(row.getByRole('button', { name: 'Restaurar' })).toHaveCount(0);
    // The row's link and hint fit a 360 px screen.
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      ),
    ).toBe(0);
    await row.getByRole('link', { name: 'Ver treino personalizado' }).click();

    await expect(page).not.toHaveURL(new RegExp(nextPath));
    await expect(page.getByRole('heading', { level: 1 })).toContainText(trainingTitle);
    await expect(
      page.getByRole('list', { name: 'Atletas do treino' }).getByRole('listitem'),
    ).toHaveText([containing(excludedName)]);
    // Not its creator: the buttons come from the API's flags.
    await expect(page.getByRole('button', { name: 'Editar', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Excluir treino agendado' })).toBeVisible();
    await page.context().close();
  });
});
