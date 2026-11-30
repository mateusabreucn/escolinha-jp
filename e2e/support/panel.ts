import { expect, type Page } from '@playwright/test';

/**
 * Clicks a nav link. On the phone only the first four items sit in the bottom bar; the rest are
 * behind "Mais".
 */
export async function openFromNav(page: Page, name: string) {
  const direct = page.getByRole('link', { name, exact: true });
  const more = page.getByRole('button', { name: 'Mais' });
  // The bar is built from the user's permissions, which arrive after the page: wait for either.
  await expect(direct.or(more).first()).toBeVisible();
  if (await direct.isVisible()) {
    await direct.click();
    return;
  }
  await more.click();
  await page.getByRole('dialog', { name: 'Mais opções' }).getByRole('link', { name }).click();
}
