import { expect, type Locator, type Page } from '@playwright/test';

/**
 * A nav link's name, with or without the count a badge adds to it: "Eventos" is read as
 * "Eventos 2 autorizações para analisar" while authorizations wait for management.
 */
function navName(name: string): RegExp {
  return new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?: \\d+ .+)?$`);
}

/** The home, known by its shortcuts: its title is a greeting that changes with every visit. */
export async function expectHome(page: Page) {
  await expect(page.getByRole('navigation', { name: 'Atalhos' })).toBeVisible();
}

/** The side or bottom menu. The home tiles repeat its links, so a nav link is looked up in it. */
const menu = (page: Page) => page.getByRole('navigation', { name: 'Navegação principal' });

/**
 * Clicks a nav link. On the phone only the first four items sit in the bottom bar; the rest are
 * behind "Mais".
 */
export async function openFromNav(page: Page, name: string) {
  const direct = menu(page).getByRole('link', { name: navName(name) });
  const more = page.getByRole('button', { name: 'Mais' });
  // The bar is built from the user's permissions, which arrive after the page: wait for either.
  await expect(direct.or(more).first()).toBeVisible();
  if (await direct.isVisible()) {
    await direct.click();
    return;
  }
  await more.click();
  await page
    .getByRole('dialog', { name: 'Mais opções' })
    .getByRole('link', { name: navName(name) })
    .click();
}

/**
 * Verifies a nav link is absent from both the visible navigation bar and (on phones) the "Mais"
 * dialog. Waits for the navigation to settle using an expected link (`presentName`).
 */
export async function expectNoNavLink(page: Page, absentName: string, presentName = 'Início') {
  await expect(menu(page).getByRole('link', { name: navName(presentName) })).toBeVisible();
  await expect(menu(page).getByRole('link', { name: navName(absentName) })).toHaveCount(0);

  const more = page.getByRole('button', { name: 'Mais' });
  if (await more.isVisible()) {
    await more.click();
    const dialog = page.getByRole('dialog', { name: 'Mais opções' });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('link', { name: navName(absentName) })).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
  }
}

/**
 * Chooses an option of a `Select` (the panel's styled dropdown, not a native `<select>`): opens the
 * list and clicks the option by its text (`label`) or its value. Playwright waits for the option, so
 * a list filled by a query needs no extra wait.
 */
export async function choose(
  select: Locator,
  option: { label: string } | { value: string },
): Promise<void> {
  await select.click();
  const page = select.page();
  const item =
    'label' in option
      ? page.getByRole('option', { name: option.label, exact: true })
      : page.locator(`[role="option"][data-value="${option.value}"]`);
  await item.click();
  await expect(page.getByRole('listbox')).toHaveCount(0);
}
