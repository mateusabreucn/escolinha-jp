import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { panel } from '../support/accounts.js';
import { athleteWithLogin, clientAddress, invitedCoach } from '../support/setup.js';

// DEV-356: "Minha conta" shows, sends, replaces and removes the signed-in person's own photo.

const PASSWORD = 'Senha-Forte-1';
const FIRST = fileURLToPath(new URL('../fixtures/foto.png', import.meta.url));
const SECOND = fileURLToPath(new URL('../fixtures/foto-exif.jpg', import.meta.url));

const unique = () => `${Date.now()}-${test.info().workerIndex}-${test.info().project.name}`;
const accountPhoto = (page: Page) => page.getByRole('img', { name: 'Sua foto' });
const headerPhoto = (page: Page) => page.getByRole('banner').locator('img[src*="/api/me/photo"]');

/** The picture is on the screen: loaded, not only asked for. */
async function expectLoaded(photo: ReturnType<typeof accountPhoto>) {
  await expect(photo).toBeVisible();
  await expect
    .poll(() => photo.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0))
    .toBe(true);
}

async function signIn(page: Page, email: string) {
  await page.getByLabel('E-mail').fill(email);
  await page.getByLabel('Senha', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page.getByRole('button', { name: /^Conta de/ })).toBeVisible();
}

/** Everything the browser keeps for the panel: addresses in Cache Storage and the stored values. */
async function browserStorage(page: Page): Promise<string> {
  return page.evaluate(async () => {
    const kept: string[] = [JSON.stringify({ ...localStorage, ...sessionStorage })];
    for (const name of await caches.keys()) {
      for (const request of await (await caches.open(name)).keys()) kept.push(request.url);
    }
    for (const { name } of await indexedDB.databases()) {
      if (name === undefined) continue;
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const open = indexedDB.open(name);
        open.onsuccess = () => resolve(open.result);
        open.onerror = () => reject(new Error(`Could not open ${name}.`));
      });
      for (const store of db.objectStoreNames) {
        const rows = await new Promise<unknown[]>((resolve, reject) => {
          const all = db.transaction(store).objectStore(store).getAll();
          all.onsuccess = () => resolve(all.result as unknown[]);
          all.onerror = () => reject(new Error(`Could not read ${store}.`));
        });
        kept.push(JSON.stringify(rows));
      }
      db.close();
    }
    return kept.join('\n');
  });
}

test('sends, replaces and removes the own photo; the header follows without a reload', async ({
  browser,
}) => {
  const address = clientAddress();
  const id = unique();
  const api = await invitedCoach(address, {
    fullName: 'Marina Prado',
    email: `foto-${id}@example.org`,
    password: PASSWORD,
  });
  const context = await browser.newContext({ storageState: await api.storageState() });
  const page = await context.newPage();
  await page.goto(`${panel}/minha-conta`);

  await expect(page.getByLabel('Enviar foto')).toBeEnabled();
  await expect(headerPhoto(page)).toHaveCount(0);
  await page.getByLabel('Enviar foto').setInputFiles(FIRST);
  await expectLoaded(accountPhoto(page));
  await expectLoaded(headerPhoto(page));

  const first = await headerPhoto(page).getAttribute('src');
  await page.getByLabel('Trocar foto').setInputFiles(SECOND);
  await expect(headerPhoto(page)).not.toHaveAttribute('src', first ?? '');
  await expectLoaded(headerPhoto(page));

  await page.getByRole('button', { name: 'Remover foto' }).click();
  await page
    .getByRole('alertdialog', { name: 'Remover sua foto?' })
    .getByRole('button', { name: 'Remover' })
    .click();
  await expect(accountPhoto(page)).toHaveCount(0);
  await expect(headerPhoto(page)).toHaveCount(0);
  await expect(page.getByLabel('Enviar foto')).toBeFocused();
  expect((await api.get('/api/me/photo')).status()).toBe(404);

  await context.close();
  await api.dispose();
});

test("an athlete's photo is one: the account and the profile show the same", async ({
  browser,
}) => {
  const address = clientAddress();
  const athlete = await athleteWithLogin(address, {
    fullName: 'Júlia Ramos',
    email: `foto-atleta-${unique()}@example.org`,
    password: PASSWORD,
  });
  const context = await browser.newContext({ storageState: await athlete.session.storageState() });
  const page = await context.newPage();
  await page.goto(`${panel}/minha-conta`);
  await expect(page.getByText('Esta foto é a mesma do seu perfil de atleta.')).toBeVisible();
  await page.getByLabel('Enviar foto').setInputFiles(FIRST);
  await expectLoaded(accountPhoto(page));

  const own = await (await athlete.session.get('/api/me/photo')).body();
  const profile = await athlete.session.get(`/api/athletes/${athlete.athleteId}/photo`);
  expect(profile.status()).toBe(200);
  expect((await profile.body()).equals(own)).toBe(true);

  await context.close();
  await athlete.session.dispose();
});

test('the photo is not kept on the device, and is gone for the next person', async ({
  browser,
}) => {
  const address = clientAddress();
  const id = unique();
  const people = [`foto-a-${id}@example.org`, `foto-b-${id}@example.org`] as const;
  const [first, second] = await Promise.all(
    people.map((email, index) =>
      invitedCoach(address, { fullName: `Pessoa ${index + 1}`, email, password: PASSWORD }),
    ),
  );
  const context = await browser.newContext({
    storageState: await first!.storageState(),
    extraHTTPHeaders: address,
  });
  const page = await context.newPage();
  await page.goto(`${panel}/minha-conta`);
  // With the service worker in charge of the page, as in the installed panel.
  await page.evaluate(async () => void (await navigator.serviceWorker.ready));
  await page.reload();
  expect(await page.evaluate(() => navigator.serviceWorker.controller !== null)).toBe(true);

  await page.getByLabel('Enviar foto').setInputFiles(FIRST);
  await expectLoaded(headerPhoto(page));
  const source = (await headerPhoto(page).getAttribute('src')) ?? '';
  expect(await browserStorage(page)).not.toContain('/photo');

  await page.getByRole('button', { name: /^Conta de/ }).click();
  await page.getByRole('menuitem', { name: 'Sair do sistema' }).click();
  await expect(page.getByLabel('E-mail')).toBeVisible();
  await expect(page.locator('img[src*="/photo"]')).toHaveCount(0);
  expect(await browserStorage(page)).not.toContain('/photo');
  // The very address that showed it answers nothing now, from no cache either.
  expect(await page.evaluate(async (url) => (await fetch(url)).status, source)).toBe(401);

  await signIn(page, people[1]);
  await page.getByRole('button', { name: /^Conta de/ }).click();
  await page.getByRole('menuitem', { name: 'Minha conta' }).click();
  await expect(page.getByLabel('Enviar foto')).toBeVisible();
  await expect(page.locator('img[src*="/photo"]')).toHaveCount(0);

  // With a photo of their own, this person sees that one, not the one before.
  await page.getByLabel('Enviar foto').setInputFiles(SECOND);
  await expectLoaded(accountPhoto(page));
  expect(await accountPhoto(page).getAttribute('src')).not.toBe(source);

  await context.close();
  await Promise.all([first!.dispose(), second!.dispose()]);
});
