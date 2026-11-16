import { expect, test } from '@playwright/test';

const panel = 'http://localhost:4173';
const site = 'http://localhost:3100';

test.describe('panel', () => {
  test('home shows the shell and a healthy API', async ({ page }) => {
    await page.goto(`${panel}/`);
    await expect(page.getByText('Escolinha JP').first()).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Início' })).toBeVisible();
    await expect(page.getByText('API: OK')).toBeVisible();
  });

  test('shows exactly one navigation for the current viewport', async ({ page }) => {
    await page.goto(`${panel}/`);
    await expect(page.getByRole('link', { name: 'Início' })).toHaveCount(1);
  });

  test('deep link to /entrar renders the login placeholder', async ({ page }) => {
    await page.goto(`${panel}/entrar`);
    await expect(page.getByRole('button', { name: 'Entrar' })).toBeVisible();
    await expect(page.getByText('Login disponível em breve')).toBeVisible();
    await expect(page.getByRole('img', { name: 'Escolinha JP' })).toBeVisible();
  });

  for (const path of ['/', '/entrar']) {
    test(`${path} has no horizontal overflow`, async ({ page }) => {
      await page.goto(`${panel}${path}`);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow).toBeLessThanOrEqual(0);
    });
  }
});

test.describe('site', () => {
  test('home shows the heading', async ({ page }) => {
    await page.goto(`${site}/`);
    await expect(page.getByRole('heading', { name: 'Escolinha JP' })).toBeVisible();
    await expect(page.getByText('Site em construção.')).toBeVisible();
    await expect(page.getByRole('img', { name: 'Escolinha JP' })).toBeVisible();
  });
});
