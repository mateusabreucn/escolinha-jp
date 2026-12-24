import { randomUUID } from 'node:crypto';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { adminStatePath, panel } from '../support/accounts.js';
import { adminApi, clientAddress, expectJson } from '../support/setup.js';

/**
 * The app shell and the shared page layout (DEV-350). jsdom has no layout, so what stays in place,
 * what scrolls and what lines up is proved here, on the built panel.
 */

/** New for each `beforeAll`: with `--repeat-each` one worker runs it more than once. */
let run = '';
const address = clientAddress();
const groupName = (index: number) => `Zona Layout ${run} ${String(index).padStart(2, '0')}`;

// One worker for the file, so the groups below are created once and not once per test.
test.describe.configure({ mode: 'default' });
test.use({ storageState: adminStatePath, extraHTTPHeaders: address });

test.beforeAll(async () => {
  run = randomUUID().slice(0, 8);
  const admin = await adminApi(address);
  for (let index = 1; index <= 30; index++) {
    const data = { name: groupName(index) };
    await expectJson(await admin.post('/api/groups', { data }), 201);
  }
  await admin.dispose();
});

const title = (page: Page) => page.getByRole('heading', { level: 1 });
const toolbar = (page: Page) => page.locator('[data-slot="page-toolbar"]');
const content = (page: Page) => page.locator('[data-slot="page-content"]');
const menu = (page: Page) => page.getByRole('navigation', { name: 'Navegação principal' });

async function open(page: Page, path: string) {
  await page.goto(`${panel}${path}`);
  await expect(title(page)).toBeVisible();
  await expect(page.getByText('Carregando…')).toHaveCount(0);
}

async function box(locator: Locator) {
  const found = await locator.boundingBox();
  if (found === null) throw new Error(`Not on screen: ${locator.toString()}`);
  return found;
}

const documentScroll = (page: Page) => page.evaluate(() => Math.round(window.scrollY));
const scrollTop = (locator: Locator) =>
  locator.evaluate((element) => Math.round(element.scrollTop));

/** How far the document could scroll: 0 when the shell fits the window. */
const documentOverflow = (page: Page) =>
  page.evaluate(() => {
    const { scrollHeight, clientHeight, scrollWidth, clientWidth } = document.documentElement;
    return { x: scrollWidth - clientWidth, y: scrollHeight - clientHeight };
  });

test.describe('from md: a fixed shell', () => {
  test.skip(({ hasTouch }) => hasTouch, 'Desktop layout only.');

  test('only the list scrolls: header, menu, title and filters stay where they are', async ({
    page,
  }) => {
    await open(page, '/grupos');
    const fixed = [
      page.getByRole('banner'),
      menu(page),
      title(page),
      page.getByRole('form', { name: 'Filtros' }),
    ];
    const before = await Promise.all(fixed.map(box));
    const last = page.getByRole('link', { name: groupName(30) });
    await last.scrollIntoViewIfNeeded();
    await expect(last).toBeInViewport();

    expect(await Promise.all(fixed.map(box))).toEqual(before);
    expect(await scrollTop(content(page))).toBeGreaterThan(0);
    expect(await documentScroll(page)).toBe(0);
    expect(await documentOverflow(page)).toEqual({ x: 0, y: 0 });
  });

  test('the document never scrolls, on any kind of page', async ({ page }) => {
    // Forms and tabs with visually hidden inputs too: those are positioned outside the flow.
    const pages = [
      '/',
      '/site?aba=secoes',
      '/mural/novo',
      '/eventos/novo',
      '/minha-conta',
      '/nada',
    ];
    for (const path of pages) {
      await open(page, path);
      expect(await documentOverflow(page), path).toEqual({ x: 0, y: 0 });
    }
  });

  test('the title, the filters and the content start at the same point on every main list', async ({
    page,
  }) => {
    const lists = [
      '/usuarios',
      '/atletas',
      '/grupos',
      '/treinos',
      '/inscricoes',
      '/eventos',
      '/estoque',
      '/frequencia',
      '/auditoria',
    ];
    const starts: Record<string, unknown> = {};
    for (const path of lists) {
      await open(page, path);
      const [heading, filters, body] = await Promise.all(
        [title(page), toolbar(page), content(page)].map(box),
      );
      const inset = await content(page).evaluate((element) => {
        const inner = element.firstElementChild!;
        return inner.getBoundingClientRect().x + parseFloat(getComputedStyle(inner).paddingLeft);
      });
      starts[path] = {
        title: [heading!.x, heading!.y],
        filters: [filters!.x, filters!.y],
        content: [inset, body!.y],
      };
    }
    const expected = starts['/usuarios'];
    expect(starts).toEqual(Object.fromEntries(lists.map((path) => [path, expected])));
  });

  test('a page without filters starts its content right under the title', async ({ page }) => {
    await open(page, '/documentos');
    await expect(toolbar(page)).toBeHidden();
    const heading = await box(title(page));
    const body = await box(content(page));
    expect(body.y - (heading.y + heading.height)).toBeLessThanOrEqual(24);
  });

  test('a new page starts at the top and Back returns to the same place in the list', async ({
    page,
  }) => {
    await open(page, '/grupos');
    const link = page.getByRole('link', { name: groupName(28) });
    await link.scrollIntoViewIfNeeded();
    const left = await scrollTop(content(page));
    expect(left).toBeGreaterThan(100);

    await link.click();
    await expect(page.getByRole('heading', { level: 1, name: groupName(28) })).toBeVisible();
    expect(await scrollTop(content(page))).toBe(0);

    await page.goBack();
    await expect(link).toBeInViewport();
    await expect.poll(() => scrollTop(content(page))).toBe(left);

    // From the menu it is a new visit, not a way back.
    await menu(page).getByRole('link', { name: 'Atletas' }).click();
    await menu(page).getByRole('link', { name: 'Grupos' }).click();
    await expect(page.getByRole('link', { name: groupName(1) })).toBeVisible();
    expect(await scrollTop(content(page))).toBe(0);
  });

  test('a window too short for the fixed areas scrolls the whole page area', async ({ page }) => {
    await page.setViewportSize({ width: 900, height: 360 });
    await open(page, '/grupos');
    expect(await documentOverflow(page)).toEqual({ x: 0, y: 0 });
    const main = page.getByRole('main');
    const last = page.getByRole('link', { name: groupName(30) });
    await last.scrollIntoViewIfNeeded();
    await expect(last).toBeInViewport();
    expect(await scrollTop(main)).toBeGreaterThan(0);
    // The title scrolled away with the rest, and everything can be reached again.
    await expect(title(page)).not.toBeInViewport();
    await page.getByRole('button', { name: 'Novo grupo' }).scrollIntoViewIfNeeded();
    await expect(title(page)).toBeInViewport();
    // The menu is taller than this window: it scrolls on its own.
    const settings = menu(page).getByRole('link', { name: 'Configurações' });
    await settings.scrollIntoViewIfNeeded();
    await expect(settings).toBeInViewport();
  });

  test('the keyboard scrolls the list, wherever the focus is', async ({ page }) => {
    await open(page, '/grupos');
    await expect(page.getByRole('link', { name: groupName(1) })).toBeVisible();
    await menu(page).getByRole('link', { name: 'Grupos' }).focus();
    await page.keyboard.press('PageDown');
    await expect.poll(() => scrollTop(content(page))).toBeGreaterThan(100);
    await page.keyboard.press('Home');
    await expect.poll(() => scrollTop(content(page))).toBe(0);

    // Focus walking back up the list never ends under the column names.
    const link = page.getByRole('link', { name: groupName(12) });
    await page.getByRole('link', { name: groupName(30) }).focus();
    while (!(await link.evaluate((element) => element === document.activeElement))) {
      await page.keyboard.press('Shift+Tab');
    }
    const columns = await box(page.getByRole('columnheader', { name: 'Grupo' }));
    expect((await box(link)).y).toBeGreaterThanOrEqual(columns.y + columns.height);
  });

  test('an empty list is centred in the content area, not in the window', async ({ page }) => {
    await open(page, '/atletas');
    await page.getByRole('searchbox').fill(`ninguém ${run}`);
    const text = page.getByText('Nenhum resultado para os filtros aplicados.');
    await expect(text).toBeVisible();
    const state = await box(page.locator('[data-slot="empty-state-body"]'));
    const area = await box(content(page));
    const middle = (at: number, size: number) => at + size / 2;
    expect(Math.abs(middle(state.x, state.width) - middle(area.x, area.width))).toBeLessThan(12);
    expect(Math.abs(middle(state.y, state.height) - middle(area.y, area.height))).toBeLessThan(24);
  });

  test('a cut text shows whole in a tooltip, one that fits shows nothing', async ({ page }) => {
    const admin = await adminApi(address);
    const long = `Fulana ${run} de Sobrenome Fictício Bastante Comprido da Silva e Albuquerque`;
    const short = `Bia ${run}`;
    for (const [index, fullName] of [long, short].entries()) {
      const data = { fullName, email: `layout-${run}-${index}@example.org`, roles: ['coach'] };
      await expectJson(await admin.post('/api/users', { data }), 201);
    }
    await admin.dispose();
    await open(page, '/usuarios');
    await page.getByRole('searchbox').fill(run);
    await expect(page.getByRole('rowheader')).toHaveCount(2);
    await page.getByRole('rowheader', { name: long }).hover();
    await expect(page.getByRole('tooltip')).toHaveText(long);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('tooltip')).toHaveCount(0);
    await page.getByRole('rowheader', { name: short }).hover();
    // Longer than the wait before a tooltip opens.
    await page.waitForTimeout(800);
    await expect(page.getByRole('tooltip')).toHaveCount(0);
  });
});

test.describe('below md: the document scrolls', () => {
  test.skip(({ hasTouch }) => !hasTouch, 'Phone layout only.');
  test.use({ viewport: { width: 360, height: 640 } });

  test('the header and the bottom bar stay, the title scrolls away, the last item is clear', async ({
    page,
  }) => {
    await open(page, '/grupos');
    const header = page.getByRole('banner');
    const before = [await box(header), await box(menu(page))];
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await expect.poll(() => documentScroll(page)).toBeGreaterThan(0);

    expect([await box(header), await box(menu(page))]).toEqual(before);
    expect(before[0]!.y).toBe(0);
    await expect(title(page)).not.toBeInViewport();
    const last = await box(content(page).getByRole('row').last());
    expect(last.y + last.height).toBeLessThanOrEqual(before[1]!.y);
  });

  test('nothing scrolls sideways', async ({ page }) => {
    for (const path of [
      '/',
      '/usuarios',
      '/atletas',
      '/grupos',
      '/semana',
      '/eventos/novo',
      '/estoque',
      '/minha-conta',
      '/configuracoes/provas',
    ]) {
      await open(page, path);
      expect((await documentOverflow(page)).x, path).toBeLessThanOrEqual(0);
    }
  });

  test('Back returns to the same place in the list and a new page starts at the top', async ({
    page,
  }) => {
    await open(page, '/grupos');
    const link = page.getByRole('link', { name: groupName(28) });
    await link.scrollIntoViewIfNeeded();
    const left = await documentScroll(page);
    expect(left).toBeGreaterThan(100);
    await link.click();
    await expect(page.getByRole('heading', { level: 1, name: groupName(28) })).toBeVisible();
    await expect.poll(() => documentScroll(page)).toBe(0);
    await page.goBack();
    await expect.poll(() => documentScroll(page)).toBe(left);
  });
});

test.describe('the way back', () => {
  test('is in the same place on every page that has one, inside the content, over the title', async ({
    page,
    hasTouch,
  }) => {
    test.slow();
    const admin = await adminApi(address);
    const group = await expectJson<{ id: string }>(
      await admin.post('/api/groups', { data: { name: `Zona Volta ${run} ${randomUUID()}` } }),
      201,
    );
    await admin.dispose();
    const pages: Record<string, string> = {
      [`/grupos/${group.id}`]: 'Voltar aos grupos',
      '/eventos/novo': 'Voltar aos eventos',
      '/treinos/novo': 'Voltar aos treinos',
      '/mural/novo': 'Voltar ao mural',
      '/configuracoes/locais': 'Voltar às configurações',
      '/configuracoes/provas': 'Voltar às configurações',
      '/configuracoes/fundacao': 'Voltar às configurações',
      '/configuracoes/competicoes': 'Voltar às configurações',
    };
    const places: Record<string, unknown> = {};
    for (const [path, name] of Object.entries(pages)) {
      await open(page, path);
      const back = page.getByRole('main').getByRole('link', { name, exact: true });
      const [button, heading, main] = await Promise.all(
        [back, title(page), page.getByRole('main')].map(box),
      );
      // On the left edge of the content, never in the padding of the page.
      expect(button!.x, path).toBe(heading!.x);
      expect(button!.x - main!.x, path).toBeGreaterThanOrEqual(16);
      expect(heading!.y - (button!.y + button!.height), path).toBeGreaterThanOrEqual(8);
      // The touch area may be larger than the button that is drawn.
      const reach = await back.evaluate((element) => {
        const { x, y, width, height } = element.getBoundingClientRect();
        const at = (offset: number) =>
          document.elementFromPoint(x + width / 2, y + height / 2 + offset) === element ||
          element.contains(document.elementFromPoint(x + width / 2, y + height / 2 + offset));
        return at(-21.5) && at(21.5);
      });
      expect(reach, path).toBe(true);
      places[path] = [button!.x, button!.y, button!.height, heading!.x, heading!.y];
    }
    const expected = places['/eventos/novo'];
    expect(places).toEqual(Object.fromEntries(Object.keys(pages).map((path) => [path, expected])));
    expect((expected as number[])[2]).toBe(hasTouch ? 44 : 32);
  });
});

test('the account menu works with the keyboard and gives the focus back', async ({ page }) => {
  await open(page, '/');
  const trigger = page.getByRole('banner').getByRole('button', { name: /^Conta de / });
  await trigger.focus();
  await page.keyboard.press('Enter');
  const items = page.getByRole('menuitem');
  await expect(items).toHaveText(['Minha conta', 'Sair do sistema']);
  await expect(items.first()).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(items.last()).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(items).toHaveCount(0);
  await expect(trigger).toBeFocused();

  await page.keyboard.press('Enter');
  await expect(items.first()).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { level: 1, name: 'Minha conta' })).toBeVisible();
});
