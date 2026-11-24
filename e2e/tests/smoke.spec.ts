import { expect, test } from '@playwright/test';

const panel = 'http://localhost:4173';
const site = 'http://localhost:3100';

test.describe('panel', () => {
  test('home without a session sends the visitor to the login', async ({ page }) => {
    await page.goto(`${panel}/`);
    await expect(page).toHaveURL(`${panel}/entrar`);
    await expect(page.getByRole('heading', { name: 'Entrar' })).toBeVisible();
  });

  test('a protected page without a session goes to the login and remembers the page', async ({
    page,
  }) => {
    await page.goto(`${panel}/usuarios`);
    await expect(page).toHaveURL(`${panel}/entrar?voltar=%2Fusuarios`);
  });

  test('login page shows the form, the forgot-password link and the shield', async ({ page }) => {
    await page.goto(`${panel}/entrar`);
    await expect(page.getByLabel('E-mail')).toBeEnabled();
    await expect(page.getByLabel('Senha')).toBeEnabled();
    await expect(page.getByRole('button', { name: 'Entrar' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Esqueci minha senha' })).toBeVisible();
    await expect(page.getByRole('img', { name: 'Escolinha JP' })).toBeVisible();
  });

  for (const path of ['/entrar', '/esqueci-a-senha', '/convite', '/redefinir-senha']) {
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
