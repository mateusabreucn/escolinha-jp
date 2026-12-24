import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { adminStatePath, panel } from '../support/accounts.js';
import { expectHome } from '../support/panel.js';
import { adminApi, clientAddress, expectJson } from '../support/setup.js';

/**
 * Theme, text size and colours (DEV-352), on the built panel: what the first paint shows, what the
 * public screens take over, and whether the layout holds at every text size. jsdom paints nothing.
 */

const KEY = 'escolinha-jp:preferences';
const TEXT_SIZES = [90, 100, 110, 125, 150];
const DARK_PAGE = 'rgb(16, 23, 42)';
const address = clientAddress();

/** The policy the panel is served with; `vite preview` sends none. */
const caddy = readFileSync(
  new URL('../../deploy/caddy/escolinha-staging.caddy', import.meta.url),
  'utf8',
);
const csp = /Content-Security-Policy "([^"]*script-src 'self'[^"]*)"/.exec(caddy)?.[1];

let run = '';
const groupName = (index: number) => `Zona Texto ${run} ${String(index).padStart(2, '0')}`;

test.describe.configure({ mode: 'default' });
// Without the service worker every request passes through the routes below.
test.use({
  storageState: adminStatePath,
  extraHTTPHeaders: address,
  serviceWorkers: 'block',
});

test.beforeAll(async () => {
  run = randomUUID().slice(0, 8);
  const admin = await adminApi(address);
  for (let index = 1; index <= 20; index++) {
    const data = { name: groupName(index) };
    await expectJson(await admin.post('/api/groups', { data }), 201);
  }
  await admin.dispose();
});

const html = (page: Page) => page.locator('html');
const pageColor = (page: Page) =>
  page.evaluate(() => getComputedStyle(document.body).backgroundColor);

async function open(page: Page, path: string) {
  await page.goto(`${panel}${path}`);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.getByText('Carregando…')).toHaveCount(0);
}

async function openMenu(page: Page) {
  await page.getByRole('button', { name: 'Acessibilidade' }).click();
  const menu = page.getByRole('dialog', { name: 'Acessibilidade' });
  await expect(menu).toBeVisible();
  return menu;
}

const themeButton = (page: Page, name: 'Usar tema escuro' | 'Usar tema claro') =>
  page.getByRole('banner').getByRole('button', { name });

/** Serves every page with the policy of the real server. */
async function servePolicy(page: Page) {
  expect(csp).toBeTruthy();
  await page.route(
    (url) => url.origin === panel && !url.pathname.includes('.'),
    async (route) => {
      if (route.request().resourceType() !== 'document') return route.fallback();
      const response = await route.fetch();
      await route.fulfill({
        response,
        headers: { ...response.headers(), 'content-security-policy': csp! },
      });
    },
  );
}

/** As if chosen on an earlier visit. */
async function save(page: Page, preferences: object) {
  await page.addInitScript(
    ([key, value]) => localStorage.setItem(key!, value!),
    [KEY, JSON.stringify(preferences)],
  );
}

const overflow = (page: Page) =>
  page.evaluate(() => {
    const { scrollHeight, clientHeight, scrollWidth, clientWidth } = document.documentElement;
    return { x: scrollWidth - clientWidth, y: scrollHeight - clientHeight };
  });

test('the chosen theme is there on reload before the app runs, under the CSP of the server', async ({
  page,
}) => {
  const refused: string[] = [];
  page.on('console', (message) => {
    if (message.text().includes('Content Security Policy')) refused.push(message.text());
  });
  await servePolicy(page);
  await open(page, '/');
  await themeButton(page, 'Usar tema escuro').click();
  await expect(html(page)).toHaveAttribute('data-theme', 'dark');

  // The app is held back: whatever is on the page now was painted without it.
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route('**/assets/*.js', async (route) => {
    await held;
    await route.fallback();
  });
  await page.reload({ waitUntil: 'commit' });
  await expect(html(page)).toHaveAttribute('data-theme', 'dark');
  await expect.poll(() => pageColor(page)).toBe(DARK_PAGE);
  await expect(page.locator('#root')).toBeEmpty();
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content', '#00336d');
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme)).toBe(
    'dark',
  );

  release();
  await expectHome(page);
  expect(await pageColor(page)).toBe(DARK_PAGE);
  expect(refused.filter((text) => text.includes('script'))).toEqual([]);
});

test('login, password screens and the enrollment form follow what was chosen inside', async ({
  page,
  context,
}) => {
  await open(page, '/');
  await themeButton(page, 'Usar tema escuro').click();
  const menu = await openMenu(page);
  await menu.getByText('Azul e amarelo').click();
  await menu.getByRole('button', { name: 'Aumentar o texto' }).click();

  // Signed out on this device; the session itself stays for the other specs.
  await context.clearCookies();
  for (const path of ['/entrar', '/esqueci-a-senha', '/convite#token=x', '/inscricao']) {
    await page.goto(`${panel}${path}`);
    await expect(page.getByRole('heading', { level: 1 }), path).toBeVisible();
    await expect(html(page)).toHaveAttribute('data-theme', 'dark');
    await expect(html(page)).toHaveAttribute('data-colors', 'blue-yellow');
    expect(await pageColor(page), path).toBe(DARK_PAGE);
    expect(
      await page.evaluate(() => getComputedStyle(document.documentElement).fontSize),
      path,
    ).toBe('17.6px');
    await expect(page.getByRole('button', { name: 'Acessibilidade' })).toHaveCount(0);
  }
});

for (const [width, height] of [
  [1280, 720],
  [360, 640],
] as const) {
  test(`at ${width} px "+" stays under the pointer, so pressing it again needs no aim`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await open(page, '/');
    const menu = await openMenu(page);
    const plus = (await menu.getByRole('button', { name: 'Aumentar o texto' }).boundingBox())!;
    for (const size of ['110%', '125%', '150%']) {
      await page.mouse.click(plus.x + plus.width / 2, plus.y + plus.height / 2);
      await expect(menu.getByRole('status')).toHaveText(size);
    }
  });
}

for (const [theme, raised] of [
  ['light', 'rgb(255, 255, 255)'],
  ['dark', 'rgb(26, 35, 56)'],
] as const) {
  test(`a toast can be seen under the policy of the real server, theme ${theme}`, async ({
    page,
  }) => {
    await servePolicy(page);
    await save(page, { theme, textSize: 100, colors: 'standard' });
    await open(page, '/configuracoes/competicoes');
    await page.getByRole('button', { name: 'Salvar', exact: true }).click();
    const toast = page.getByRole('status').filter({ hasText: 'Nenhuma alteração para salvar.' });
    await expect(toast).toBeInViewport({ ratio: 1 });
    await expect(toast).toHaveCSS('background-color', raised);
    await expect(toast).toHaveCSS('font-family', /Barlow/);
  });
}

test('the panel follows the device until the first click on the theme button, which is kept', async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await open(page, '/');
  await expect(html(page)).toHaveAttribute('data-theme', 'dark');
  await page.emulateMedia({ colorScheme: 'light' });
  await expect(html(page)).toHaveAttribute('data-theme', 'light');
  await expect(themeButton(page, 'Usar tema escuro')).toBeVisible();
  await page.emulateMedia({ colorScheme: 'dark' });

  await themeButton(page, 'Usar tema claro').click();
  await expect(html(page)).toHaveAttribute('data-theme', 'light');
  await page.reload();
  await expect(themeButton(page, 'Usar tema escuro')).toBeVisible();
  await expect(html(page)).toHaveAttribute('data-theme', 'light');
});

test('the "system" an earlier version saved opens in the theme of the device, with no flash', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.emulateMedia({ colorScheme: 'dark' });
  await save(page, { theme: 'system', textSize: 110, colors: 'standard' });
  // Without the app: this is what `theme.js` alone paints.
  await page.route('**/assets/*.js', (route) => route.abort());
  await page.goto(`${panel}/`);
  await expect(html(page)).toHaveAttribute('data-theme', 'dark');
  await expect.poll(() => pageColor(page)).toBe(DARK_PAGE);
  await page.unroute('**/assets/*.js');

  await open(page, '/');
  await expect(html(page)).toHaveAttribute('data-theme', 'dark');
  await expect(themeButton(page, 'Usar tema claro')).toBeVisible();
  expect(errors).toEqual([]);
});

/** The first visible control of a kind of page, down to dialogs and long forms. */
const PAGES = [
  '/',
  '/usuarios',
  '/atletas',
  '/grupos',
  '/semana',
  '/treinos/novo',
  '/eventos/novo',
  '/mural/novo',
  '/estoque',
  '/frequencia',
  '/site',
  '/minha-conta',
  '/configuracoes',
  '/configuracoes/provas',
];

test.describe('at 150% on a phone of 360 × 640', () => {
  test.skip(({ hasTouch }) => !hasTouch, 'Phone layout only.');
  test.use({ viewport: { width: 360, height: 640 } });

  test('nothing scrolls sideways, inside the panel or out of it', async ({ page, context }) => {
    test.slow();
    await save(page, { theme: 'light', textSize: 150, colors: 'standard' });
    for (const path of PAGES) {
      await open(page, path);
      expect((await overflow(page)).x, path).toBeLessThanOrEqual(0);
    }
    await context.clearCookies();
    for (const path of ['/entrar', '/esqueci-a-senha', '/inscricao']) {
      await page.goto(`${panel}${path}`);
      await expect(page.getByRole('heading', { level: 1 }), path).toBeVisible();
      expect((await overflow(page)).x, path).toBeLessThanOrEqual(0);
    }
  });

  for (const textSize of TEXT_SIZES) {
    test(`at ${textSize}% every label of the bottom bar fits its entry`, async ({ page }) => {
      await save(page, { theme: 'light', textSize, colors: 'standard' });
      await open(page, '/');
      const bar = page.getByRole('navigation', { name: 'Navegação principal' });
      const entries = bar.locator('a, button');
      const cut = await entries.evaluateAll((elements) =>
        elements
          .filter((element) => {
            // The label alone: the count of a badge has a text of its own for screen readers.
            const label = [...element.childNodes].find(
              ({ nodeType }) => nodeType === Node.TEXT_NODE,
            )!;
            const range = document.createRange();
            range.selectNodeContents(label);
            const text = range.getBoundingClientRect();
            const entry = element.getBoundingClientRect();
            return text.left < entry.left - 0.5 || text.right > entry.right + 0.5;
          })
          .map((element) => element.textContent),
      );
      expect(cut).toEqual([]);
    });
  }

  test('the calendar of a date field fits the screen', async ({ page }) => {
    await save(page, { theme: 'light', textSize: 150, colors: 'standard' });
    await open(page, '/eventos/novo');
    await page.getByRole('button', { name: 'Abrir calendário' }).first().click();
    const calendar = page.getByRole('dialog', { name: 'Calendário' });
    await expect(calendar.getByRole('grid')).toBeVisible();
    expect(
      await calendar.evaluate((element) => {
        const { left, top, right, bottom } = element.getBoundingClientRect();
        return {
          inside: left >= 0 && top >= 0 && right <= innerWidth && bottom <= innerHeight,
          sideways: element.scrollWidth - element.clientWidth,
        };
      }),
    ).toEqual({ inside: true, sideways: 0 });
  });

  test('every control of the accessibility menu can be reached', async ({ page }) => {
    await save(page, { theme: 'light', textSize: 150, colors: 'standard' });
    await open(page, '/');
    const menu = await openMenu(page);
    const controls = menu.locator('button, label');
    for (const control of await controls.all()) {
      await control.scrollIntoViewIfNeeded();
      await expect(control).toBeInViewport({ ratio: 0.9 });
    }
    // Back to the way it was, from the largest text.
    await menu.getByRole('button', { name: 'Voltar ao tamanho padrão' }).click();
    await expect(menu.getByRole('status')).toHaveText('100%');
  });
});

const LONG_NAME =
  'Maximilianadasdores Wolfeschlegelstein de Albuquerque Cavalcanti e Figueiredo Montenegro';

/** The signed-in person, with another name. */
async function signInAs(page: Page, fullName: string) {
  await page.route('**/api/auth/me', async (route) => {
    const response = await route.fetch();
    const user = (await response.json()) as object;
    await route.fulfill({ response, json: { ...user, fullName } });
  });
}

test.describe('the header', () => {
  /** What of the header is out of its place: over a neighbour, out of the window or cut. */
  const misplaced = (page: Page) =>
    page.getByRole('banner').evaluate((header) => {
      const name = header.querySelector('a span')!;
      const boxes = [header.querySelector('a img')!, name, ...header.querySelectorAll('button')]
        .map((element) => ({
          what: element.getAttribute('aria-label') ?? element.textContent ?? 'shield',
          box: element.getBoundingClientRect(),
          cut: element.scrollWidth > element.clientWidth + 1 && element.clientWidth > 1,
        }))
        // Read by a screen reader only: it takes no room.
        .filter(({ box }) => box.width > 1);
      const wrong: string[] = [];
      for (const [index, { what, box, cut }] of boxes.entries()) {
        const previous = boxes[index - 1]?.box.right ?? 0;
        if (box.left < previous - 0.5) wrong.push(`${what} is over what comes before it`);
        if (box.right > innerWidth + 0.5) wrong.push(`${what} leaves the window`);
        if (cut) wrong.push(`${what} is cut`);
      }
      // Each part of the name is one line.
      for (const part of name.querySelectorAll('span')) {
        if (part.getClientRects().length > 1) wrong.push(`${part.textContent} wraps`);
      }
      return wrong;
    });

  for (const textSize of TEXT_SIZES) {
    test(`fits at ${textSize}%, also with a very long name of the person`, async ({
      page,
      hasTouch,
    }) => {
      await signInAs(page, LONG_NAME);
      await save(page, { theme: 'light', textSize, colors: 'standard' });
      for (const width of hasTouch ? [320, 360, 412] : [768, 1024, 1280]) {
        await page.setViewportSize({ width, height: 740 });
        await open(page, '/minha-conta');
        expect(await misplaced(page), `${width} px`).toEqual([]);
        expect((await overflow(page)).x, `${width} px`).toBeLessThanOrEqual(0);
        const home = page.getByRole('banner').getByRole('link', { name: 'Hub Escolinha JP' });
        await expect(home).toBeVisible();
        for (const button of await page.getByRole('banner').getByRole('button').all()) {
          const { width: across, height } = (await button.boundingBox())!;
          expect(Math.min(across, height), `${width} px`).toBeGreaterThanOrEqual(44);
        }
      }
    });
  }

  test('at 360 px the name of the panel is on one line, and on two with the largest text', async ({
    page,
    hasTouch,
  }) => {
    test.skip(!hasTouch, 'Phone layout only.');
    await open(page, '/');
    const [hub, rest] = ['Hub', 'Escolinha JP'].map((text) =>
      page.getByRole('banner').getByText(text, { exact: true }),
    );
    const tops = async () => [(await hub!.boundingBox())!.y, (await rest!.boundingBox())!.y];
    let [first, second] = await tops();
    expect(second).toBe(first);
    const menu = await openMenu(page);
    for (let press = 0; press < 3; press++) {
      await menu.getByRole('button', { name: 'Aumentar o texto' }).click();
    }
    [first, second] = await tops();
    expect(second).toBeGreaterThan(first!);
  });

  test('the account menu fits a phone at 150% with a very long name, and works under the CSP', async ({
    page,
  }) => {
    const refused: string[] = [];
    page.on('console', (message) => {
      if (message.text().includes('Content Security Policy')) refused.push(message.text());
    });
    await servePolicy(page);
    await signInAs(page, LONG_NAME);
    await save(page, { theme: 'dark', textSize: 150, colors: 'standard' });
    await page.setViewportSize({ width: 360, height: 640 });
    await open(page, '/');
    refused.length = 0;
    const trigger = page.getByRole('button', { name: `Conta de ${LONG_NAME}` });
    await trigger.click();
    const menu = page.getByRole('menu');
    await expect(menu.getByText(LONG_NAME)).toBeVisible();
    for (const name of ['Minha conta', 'Sair do sistema']) {
      const item = menu.getByRole('menuitem', { name });
      await item.scrollIntoViewIfNeeded();
      await expect(item).toBeInViewport({ ratio: 1 });
      expect((await item.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    }
    expect(await menu.evaluate((element) => element.scrollWidth - element.clientWidth)).toBe(0);
    expect((await overflow(page)).x).toBeLessThanOrEqual(0);
    await page.keyboard.press('Escape');
    await expect(menu).toBeHidden();
    await expect(trigger).toBeFocused();
    expect(refused).toEqual([]);
  });
});

test.describe('the tabs of a page on a phone', () => {
  test.skip(({ hasTouch }) => !hasTouch, 'Phone layout only.');

  test('keep their labels apart', async ({ page }) => {
    await open(page, '/estoque');
    const labels = await page.getByRole('tab').evaluateAll((tabs) =>
      tabs.map((tab) => {
        const range = document.createRange();
        range.selectNodeContents(tab);
        const { left, right } = range.getBoundingClientRect();
        return { left, right };
      }),
    );
    expect(labels.length).toBeGreaterThan(2);
    for (const [index, label] of labels.slice(1).entries()) {
      expect(label.left - labels[index]!.right).toBeGreaterThanOrEqual(24);
    }
  });
});

test.describe('at 1280 × 720', () => {
  test.skip(({ hasTouch }) => hasTouch, 'Desktop layout only.');
  test.use({ viewport: { width: 1280, height: 720 } });

  const inView = async (locator: Locator) => {
    await locator.scrollIntoViewIfNeeded();
    await expect(locator).toBeInViewport({ ratio: 0.9 });
  };

  for (const textSize of TEXT_SIZES) {
    test(`at ${textSize}% the whole list can be read and the document never scrolls`, async ({
      page,
    }) => {
      await save(page, { theme: 'light', textSize, colors: 'standard' });
      await open(page, '/grupos');
      expect(await overflow(page)).toEqual({ x: 0, y: 0 });
      const list = page.locator('[data-slot="page-content"]');
      const fixed = await list.evaluate(
        (element) => getComputedStyle(element).overflowY === 'auto',
      );
      // Either the list has room for some rows of its own, or the page scrolls as a whole.
      if (fixed) {
        const rem = (16 * textSize) / 100;
        expect((await list.boundingBox())!.height).toBeGreaterThanOrEqual(12 * rem);
      }
      expect(fixed).toBe(textSize <= 110);

      await inView(page.getByRole('link', { name: groupName(20) }));
      await inView(page.getByRole('heading', { level: 1 }));
      await inView(page.getByRole('button', { name: 'Novo grupo' }));
      const menu = page.getByRole('navigation', { name: 'Navegação principal' });
      await inView(menu.getByRole('link', { name: 'Configurações' }));
    });
  }

  test('at 150% no page scrolls sideways or past the window', async ({ page }) => {
    test.slow();
    await save(page, { theme: 'light', textSize: 150, colors: 'standard' });
    for (const path of PAGES) {
      await open(page, path);
      expect(await overflow(page), path).toEqual({ x: 0, y: 0 });
      const main = page.getByRole('main');
      expect(
        await main.evaluate((element) => element.scrollWidth - element.clientWidth),
        path,
      ).toBeLessThanOrEqual(0);
    }
  });
});
