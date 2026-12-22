import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import {
  expect,
  test,
  type APIRequestContext,
  type Browser,
  type Locator,
  type Page,
} from '@playwright/test';
import { panel } from '../support/accounts.js';
import { todayInRioVerde } from '../support/dates.js';
import {
  apiAs,
  athleteWithoutLogin,
  clientAddress,
  expectJson,
  invitedCoach,
  minorWithGuardian,
  type Session,
} from '../support/setup.js';

const pdf = fileURLToPath(new URL('../fixtures/documento.pdf', import.meta.url));

const coachPassword = 'Treino-Treino-1';
const guardianPassword = 'Familia-Familia-1';

// Unique per run of this file: the mobile and desktop projects, and a reused database, never collide.
const run = randomUUID().slice(0, 8);
const address = clientAddress();
const today = todayInRioVerde();
const groupName = `Chamada ${run}`;
const trainingTitle = `Rodagem ${run}`;
const anaName = `Ana Chamada ${run}`;
const biaName = `Bia Chamada ${run}`;
const caioName = `Caio Chamada ${run}`;
const guardianName = `Marta Responsavel ${run}`;
const guardianEmail = `responsavel-chamada-${run}@example.org`;
const reasonText = `Consulta médica marcada ${run}`;

let coachSession: Session | null = null;
let otherCoachSession: Session | null = null;
let guardianSession: Session | null = null;
let caioId = '';
let assignmentId = '';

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

const rollCallPath = () => `/chamada/${assignmentId}`;

const athleteRow = (page: Page, name: string) =>
  page.getByRole('list', { name: 'Atletas da chamada' }).getByRole('listitem', { name });

const markButton = (row: Locator, label: 'Presente' | 'Falta' | 'Justificado') =>
  row.getByRole('button', { name: label, exact: true });

const waiting = (count: number) =>
  count === 1 ? '1 marcação aguardando internet' : `${count} marcações aguardando internet`;

/** A pattern that finds this text, whatever characters the API wrote in it. */
const containing = (text: string) => new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));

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

/**
 * One athlete's line of the report. A phone shows a card per athlete and a wide screen a table
 * row; both say the same numbers.
 */
async function expectReportRow(
  page: Page,
  name: string,
  expected: {
    present: number;
    absent: number;
    excused: number;
    expectedDays: number;
    percentage: string;
  },
) {
  const { present, absent, excused, expectedDays, percentage } = expected;
  const wide = (page.viewportSize()?.width ?? 0) >= 1024;
  if (wide) {
    const row = page.getByRole('row', { name: containing(name) });
    await expect(row.getByRole('rowheader')).toContainText(name);
    const cells = row.getByRole('cell');
    for (const [index, value] of [present, absent, excused, expectedDays].entries()) {
      await expect(cells.nth(index)).toContainText(String(value));
    }
    await expect(cells.nth(4)).toContainText(percentage);
    return;
  }
  const card = page
    .getByRole('table', { name: 'Frequência dos atletas' })
    .getByRole('row', { name });
  await expect(card).toContainText(percentage);
  // The four counts are the first cells after the name; the phone card writes each label before it.
  const counts = card.getByRole('cell');
  for (const [index, value] of [present, absent, excused, expectedDays].entries()) {
    await expect(counts.nth(index)).toContainText(String(value));
  }
}

// One group per run of this file: each step needs the one before it.
test.describe.configure({ mode: 'serial' });
test.describe('roll call offline, justification accepted and the report', () => {
  test.beforeAll(async () => {
    const coach = await invitedCoach(address, {
      fullName: `Treinador Chamada ${run}`,
      email: `treinador-chamada-${run}@example.org`,
      password: coachPassword,
    });

    const group = await expectJson<{ id: string }>(
      await coach.post('/api/groups', { data: { name: groupName } }),
      201,
    );
    const anaId = await athleteWithoutLogin(address, anaName);
    const biaId = await athleteWithoutLogin(address, biaName);
    const caio = await minorWithGuardian(address, {
      athleteName: caioName,
      guardianName,
      guardianEmail,
      guardianPassword,
    });
    caioId = caio.athleteId;
    guardianSession = await stateOf(caio.session);
    await expectJson(
      await coach.post(`/api/groups/${group.id}/members`, {
        data: { athleteIds: [anaId, biaId, caioId] },
      }),
      200,
    );

    const training = await expectJson<{ id: string }>(
      await coach.post('/api/trainings', { data: { mode: 'prescribed', title: trainingTitle } }),
      201,
    );
    const assignment = await expectJson<{ id: string }>(
      await coach.post(`/api/trainings/${training.id}/assignments`, {
        data: { groupId: group.id, date: today, startTime: '08:00', endTime: '09:30' },
      }),
      201,
    );
    assignmentId = assignment.id;
    coachSession = await stateOf(coach);

    // The coach of another group, who has nothing to do with this training.
    const other = await invitedCoach(address, {
      fullName: `Treinador Vizinho ${run}`,
      email: `treinador-vizinho-chamada-${run}@example.org`,
      password: coachPassword,
    });
    await expectJson(await other.post('/api/groups', { data: { name: `Saltos ${run}` } }), 201);
    otherCoachSession = await stateOf(other);
  });

  test('the coach marks the roll call offline, reloads still offline and sees "Salvo" back online', async ({
    browser,
  }) => {
    const page = await signedIn(browser, coachSession, rollCallPath());
    const context = page.context();
    // Opened with internet once: the server freezes the list of athletes.
    await expect(page.getByRole('heading', { name: 'Chamada' })).toBeVisible();
    await expect(page.getByText(trainingTitle)).toBeVisible();
    await expect(athleteRow(page, caioName)).toBeVisible();
    await expect(athleteRow(page, anaName)).toBeVisible();
    await expect(athleteRow(page, biaName)).toBeVisible();
    await waitForServiceWorker(page);

    await context.setOffline(true);
    await markButton(athleteRow(page, caioName), 'Falta').click();
    // Fills only who nobody marked yet: the athlete marked absent keeps the mark.
    await page.getByRole('button', { name: 'Marcar todos presentes' }).click();

    const state = page.getByRole('status').filter({ hasText: 'Sem internet' });
    await expect(state).toHaveText('Sem internet: as marcações ficam guardadas neste aparelho');
    await expect(page.getByRole('link', { name: waiting(3) })).toBeVisible();
    await expect(athleteRow(page, anaName)).toContainText('pendente');

    // Still offline, the page comes back from the phone: the marks are still waiting.
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Chamada' })).toBeVisible();
    await expect(page.getByRole('link', { name: waiting(3) })).toBeVisible();
    for (const name of [anaName, biaName, caioName]) {
      await expect(athleteRow(page, name)).toContainText('pendente');
    }
    await expect(markButton(athleteRow(page, anaName), 'Presente')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(markButton(athleteRow(page, biaName), 'Presente')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(markButton(athleteRow(page, caioName), 'Falta')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(page.getByRole('group', { name: 'Contagem' })).toContainText('Sem marcação0');
    await expect(page.getByText('Salvo', { exact: true })).toHaveCount(0);

    // The internet is back: the queue goes out and the screen says so only after the server did.
    await context.setOffline(false);
    await expect(page.getByText('Salvo', { exact: true })).toBeVisible();
    await expect(page.getByRole('link', { name: /aguardando internet/ })).toHaveCount(0);
    for (const name of [anaName, biaName, caioName]) {
      await expect(athleteRow(page, name)).not.toContainText('pendente');
    }

    // What the server kept, read with the coach's own session.
    const api = await apiAs(address, saved(coachSession));
    const stored = await expectJson<{
      records: { fullName: string; status: string | null }[];
    }>(await api.get(`/api/assignments/${assignmentId}/attendance`), 200);
    await api.dispose();
    expect(
      Object.fromEntries(stored.records.map(({ fullName, status }) => [fullName, status])),
    ).toEqual({ [anaName]: 'present', [biaName]: 'present', [caioName]: 'absent' });
    await context.close();
  });

  test('the guardian of the absent athlete sends a justification with a PDF', async ({
    browser,
  }) => {
    const page = await signedIn(browser, guardianSession);
    await expect(page).toHaveURL(new RegExp(`/minha-area/${caioId}`));
    await page.getByRole('tab', { name: 'Frequência' }).click();
    // The month already shows the absence the coach marked.
    await expect(page.getByRole('list', { name: 'Dias do mês' })).toContainText('Falta');

    await page.getByRole('button', { name: 'Enviar justificativa' }).click();
    const dialog = page.getByRole('dialog', { name: 'Enviar justificativa' });
    await dialog.getByLabel('Data', { exact: true }).fill(today);
    await dialog.getByLabel('Motivo').fill(reasonText);
    await dialog.getByLabel('Anexar arquivo (opcional)').setInputFiles(pdf);
    await expect(dialog.getByText(/Arquivo escolhido: documento\.pdf/)).toBeVisible();
    await dialog.getByRole('button', { name: 'Enviar', exact: true }).click();

    await expect(dialog).toBeHidden();
    await expect(page.getByText(/^Justificativa enviada\./)).toBeVisible();
    const sent = page.getByRole('listitem').filter({ hasText: reasonText });
    await expect(sent).toContainText('Pendente');
    await expect(sent.getByRole('link', { name: /Abrir documento\.pdf/ })).toBeVisible();
    await page.context().close();
  });

  test('the coach accepts the justification and the roll call shows "Justificado"', async ({
    browser,
  }) => {
    const page = await signedIn(browser, coachSession, rollCallPath());
    // Waiting for a decision, the roll call says so and still counts the athlete as absent.
    await expect(athleteRow(page, caioName)).toContainText('Justificativa pendente');
    await expect(page.getByRole('group', { name: 'Contagem' })).toContainText('Faltas1');

    await page.goto(`${panel}/frequencia?aba=justificativas`);
    const queue = page.getByRole('table', { name: 'Justificativas pendentes' });
    const item = queue.getByRole('row', { name: caioName });
    await expect(item).toContainText(reasonText);
    await expect(item.getByRole('link', { name: /Abrir documento\.pdf/ })).toBeVisible();
    await item.getByRole('button', { name: /^Aceitar a justificativa de / }).click();
    const decision = page.getByRole('dialog', { name: `Aceitar a justificativa de ${caioName}?` });
    await decision.getByRole('button', { name: 'Aceitar', exact: true }).click();
    await expect(page.getByText('Justificativa aceita.')).toBeVisible();
    await expect(item).toHaveCount(0);

    await page.goto(`${panel}${rollCallPath()}`);
    const caio = athleteRow(page, caioName);
    await expect(caio.getByText('Justificado', { exact: true })).toBeVisible();
    await expect(caio).not.toContainText('Justificativa pendente');
    const counts = page.getByRole('group', { name: 'Contagem' });
    await expect(counts).toContainText('Faltas justificadas1');
    await expect(counts).toContainText('Faltas0');
    await expect(counts).toContainText('Presenças2');
    await page.context().close();
  });

  test('the report shows the athlete as excused and the percentage that follows', async ({
    browser,
  }) => {
    const page = await signedIn(browser, coachSession, '/frequencia');
    await expect(page.getByRole('heading', { name: 'Frequência', level: 1 })).toBeVisible();

    // The two who came attended the only day; the excused absence leaves the count (M6-D18).
    await expectReportRow(page, anaName, {
      present: 1,
      absent: 0,
      excused: 0,
      expectedDays: 1,
      percentage: '100%',
    });
    await expectReportRow(page, biaName, {
      present: 1,
      absent: 0,
      excused: 0,
      expectedDays: 1,
      percentage: '100%',
    });
    await expectReportRow(page, caioName, {
      present: 0,
      absent: 0,
      excused: 1,
      expectedDays: 1,
      percentage: '—',
    });
    await page.context().close();
  });

  test('a coach of another group gets 404 on that session', async ({ browser }) => {
    const page = await signedIn(browser, otherCoachSession);
    const opened = page.waitForResponse(
      (response) =>
        response.request().method() === 'POST' &&
        response.url().endsWith(`/api/assignments/${assignmentId}/attendance`),
    );
    await page.goto(`${panel}${rollCallPath()}`);
    expect((await opened).status()).toBe(404);
    await expect(page.getByText('Treino agendado não encontrado.')).toBeVisible();
    await expect(page.getByText(caioName)).toHaveCount(0);
    await page.context().close();

    // The same wall holds below the screen: reading and marking the session are both refused.
    const own = await apiAs(address, saved(coachSession));
    const { id: sessionId } = await expectJson<{ id: string }>(
      await own.get(`/api/assignments/${assignmentId}/attendance`),
      200,
    );
    await own.dispose();
    const other = await apiAs(address, saved(otherCoachSession));
    expect((await other.get(`/api/assignments/${assignmentId}/attendance`)).status()).toBe(404);
    const mark = await other.put(`/api/attendance/sessions/${sessionId}/records`, {
      data: {
        records: [{ athleteId: caioId, status: 'present', markedAt: new Date().toISOString() }],
      },
    });
    expect(mark.status()).toBe(404);
    await other.dispose();
  });
});
