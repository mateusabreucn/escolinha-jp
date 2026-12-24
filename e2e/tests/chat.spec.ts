import { randomUUID } from 'node:crypto';
import {
  expect,
  test,
  type APIRequestContext,
  type Browser,
  type Locator,
  type Page,
} from '@playwright/test';
import { adminStatePath, panel } from '../support/accounts.js';
import { openFromNav } from '../support/panel.js';
import {
  adminApi,
  apiAs,
  athleteWithLogin,
  clientAddress,
  expectJson,
  invitedCoach,
  minorWithGuardian,
  type Session,
} from '../support/setup.js';

/**
 * The floating chat (DEV-353): a coach writes, the athlete sees it and answers, the coach sees the
 * answer and the count clears, and an unrelated guardian never sees any of it. Then what jsdom
 * cannot show: the button never covers the end of a page and the panel never blocks it.
 */

const password = 'Conversa-Conversa-1';
// Unique per run of this file: the mobile and desktop projects, and a reused database, never collide.
const run = randomUUID().slice(0, 8);
const address = clientAddress();
const athleteName = `Ana Conversa ${run}`;
const question = `Consegue chegar às 18h amanhã? ${run}`;
const answer = `Consigo sim, até lá! ${run}`;

let coachSession: Session;
let athleteSession: Session;
let outsiderSession: Session;
let athleteId = '';

async function stateOf(api: APIRequestContext): Promise<Session> {
  const state = await api.storageState();
  await api.dispose();
  return state;
}

async function signedIn(browser: Browser, session: Session, path = '/minha-conta'): Promise<Page> {
  const context = await browser.newContext({ extraHTTPHeaders: address, storageState: session });
  const page = await context.newPage();
  await page.goto(`${panel}${path}`);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  return page;
}

const launcher = (page: Page) => page.getByRole('button', { name: /^Conversas/ });
const chat = (page: Page) => page.getByRole('dialog', { name: /Conversa/ });
const field = (page: Page) => chat(page).getByRole('textbox', { name: 'Mensagem' });

async function openWithAthlete(page: Page) {
  await launcher(page).click();
  await chat(page).getByRole('searchbox', { name: 'Buscar atleta' }).fill(run);
  await chat(page)
    .getByRole('button', { name: new RegExp(athleteName) })
    .click();
}

async function send(page: Page, text: string) {
  await field(page).fill(text);
  await chat(page).getByRole('button', { name: 'Enviar' }).click();
  await expect(chat(page).getByText(text, { exact: true })).toBeVisible();
  await expect(chat(page).getByText('Enviando…')).toHaveCount(0);
}

async function box(locator: Locator) {
  const found = await locator.boundingBox();
  if (found === null) throw new Error(`Not on screen: ${locator.toString()}`);
  return found;
}

/** Saving a form with no change shows a toast and writes nothing. */
async function showToast(page: Page): Promise<Locator> {
  await page.goto(`${panel}/configuracoes/frequencia`);
  await page.getByRole('button', { name: 'Salvar' }).click();
  const toast = page.locator('[data-sonner-toast]').first();
  await expect(toast).toBeVisible();
  return toast;
}

test.describe.configure({ mode: 'serial' });

let phone = false;
test.beforeEach(({ hasTouch }) => {
  phone = hasTouch === true;
});

test.beforeAll(async () => {
  const coach = await invitedCoach(address, {
    fullName: `Treinador Conversa ${run}`,
    email: `treinador-conversa-${run}@example.org`,
    password,
  });
  const athlete = await athleteWithLogin(address, {
    fullName: athleteName,
    email: `ana-conversa-${run}@example.org`,
    password,
  });
  athleteId = athlete.athleteId;
  const group = await expectJson<{ id: string }>(
    await coach.post('/api/groups', { data: { name: `Conversa ${run}` } }),
    201,
  );
  await coach.post(`/api/groups/${group.id}/members`, { data: { athleteIds: [athleteId] } });
  coachSession = await stateOf(coach);
  athleteSession = await stateOf(athlete.session);

  const outsider = await minorWithGuardian(address, {
    athleteName: `Pedro Alheio ${run}`,
    guardianName: `Joana Alheia ${run}`,
    guardianEmail: `joana-alheia-${run}@example.org`,
    guardianPassword: password,
  });
  outsiderSession = await stateOf(outsider.session);
});

test('a coach writes, the athlete answers, the coach sees it and the count clears', async ({
  browser,
}) => {
  const coach = await signedIn(browser, coachSession);
  const athlete = await signedIn(browser, athleteSession);
  if (phone) {
    await coach.setViewportSize({ width: 360, height: 640 });
    await athlete.setViewportSize({ width: 360, height: 640 });
  }

  await openWithAthlete(coach);
  await send(coach, question);

  await athlete.reload();
  await expect(athlete.getByRole('button', { name: 'Conversas, 1 não lida' })).toBeVisible();
  await launcher(athlete).click();
  await expect(chat(athlete).getByText(question, { exact: true })).toBeVisible();
  await send(athlete, answer);
  await chat(athlete).getByRole('button', { name: 'Fechar conversas' }).click();
  await expect(athlete.getByRole('button', { name: 'Conversas', exact: true })).toBeVisible();

  // The coach's conversation is open: the answer arrives on its own.
  await expect(chat(coach).getByText(answer, { exact: true })).toBeVisible({ timeout: 10_000 });
  await chat(coach).getByRole('button', { name: 'Fechar conversas' }).click();
  await coach.reload();
  await expect(coach.getByRole('button', { name: 'Conversas', exact: true })).toBeVisible();

  // Nothing of it stays in the browser or in the address.
  for (const page of [coach, athlete]) {
    const kept = await page.evaluate(async () => {
      const responses: string[] = [];
      for (const name of await caches.keys()) {
        const cache = await caches.open(name);
        responses.push(...(await cache.keys()).map((request) => request.url));
      }
      return JSON.stringify([{ ...localStorage }, { ...sessionStorage }, responses, history.state]);
    });
    expect(`${kept} ${page.url()}`).not.toContain(run);
    expect(kept).not.toContain('/api/chat');
  }
  await coach.context().close();
  await athlete.context().close();
});

test('an unrelated guardian never sees the conversation', async ({ browser }) => {
  const page = await signedIn(browser, outsiderSession);
  await expect(page.getByRole('button', { name: 'Conversas', exact: true })).toBeVisible();
  await launcher(page).click();
  // Straight to the conversation of the one athlete they answer for.
  await expect(chat(page)).toContainText(`Pedro Alheio ${run}`);
  await expect(chat(page).getByText('Nenhuma mensagem ainda')).toBeVisible();
  await expect(chat(page).getByText(question)).toHaveCount(0);
  await page.context().close();

  const api = await apiAs(address, outsiderSession);
  expect((await api.get(`/api/chat/conversations/${athleteId}`)).status()).toBe(404);
  const list = await (await api.get('/api/chat/conversations')).text();
  expect(list).not.toContain(athleteName);
  await api.dispose();
});

test.describe('where the button and the panel sit', () => {
  test.use({ storageState: adminStatePath, extraHTTPHeaders: address });

  test.beforeAll(async () => {
    const admin = await adminApi(address);
    for (let index = 1; index <= 25; index++) {
      const data = { name: `Fila ${run} ${String(index).padStart(2, '0')}` };
      await expectJson(await admin.post('/api/groups', { data }), 201);
    }
    await admin.dispose();
  });

  test('the last row of a long list and the bottom bar stay clear of the button', async ({
    page,
  }) => {
    await page.goto(`${panel}/grupos`);
    await expect(page.getByRole('link', { name: `Fila ${run} 25` })).toBeVisible();
    await page.evaluate(() => {
      window.scrollTo(0, document.documentElement.scrollHeight);
      const content = document.querySelector('[data-slot="page-content"]');
      if (content) content.scrollTop = content.scrollHeight;
    });
    const button = await box(launcher(page));
    const last = await box(page.locator('[data-slot="page-content"]').getByRole('row').last());
    expect(last.y + last.height).toBeLessThanOrEqual(button.y);
    expect(Math.min(button.width, button.height)).toBeGreaterThanOrEqual(44);
    if (phone) {
      const bar = await box(page.getByRole('navigation', { name: 'Navegação principal' }));
      expect(button.y + button.height).toBeLessThanOrEqual(bar.y);
    }
  });

  test('a toast is never under the button', async ({ page }) => {
    const toast = await showToast(page);
    await expect
      .poll(async () => {
        const [button, card] = [await box(launcher(page)), await box(toast)];
        return card.y + card.height <= button.y;
      })
      .toBe(true);
  });

  test('from md a toast shows beside the open chat, never over it', async ({ page }) => {
    test.skip(phone, 'On a phone the chat covers the page.');
    for (const width of [1280, 768]) {
      await page.setViewportSize({ width, height: 800 });
      const toast = await showToast(page);
      await launcher(page).click();
      await expect
        .poll(async () => {
          const [window, card] = [await box(chat(page)), await box(toast)];
          return card.x >= 0 && card.x + card.width <= window.x;
        })
        .toBe(true);
    }
  });

  test('from md the page stays usable next to the open chat; on a phone Back closes it', async ({
    page,
  }) => {
    await page.goto(`${panel}/minha-conta`);
    await launcher(page).click();
    await expect(chat(page)).toBeVisible();
    if (phone) {
      const size = page.viewportSize()!;
      await expect.poll(() => box(chat(page))).toEqual({ x: 0, y: 0, ...size });
      await page.goBack();
      await expect(chat(page)).toHaveCount(0);
      await expect(page).toHaveURL(`${panel}/minha-conta`);
      return;
    }
    await openFromNav(page, 'Grupos');
    await expect(page.getByRole('heading', { level: 1, name: 'Grupos' })).toBeVisible();
    await expect(chat(page)).toBeVisible();
    await chat(page).getByRole('searchbox').focus();
    await page.keyboard.press('Escape');
    await expect(chat(page)).toHaveCount(0);
    await expect(launcher(page)).toBeFocused();
  });
});
