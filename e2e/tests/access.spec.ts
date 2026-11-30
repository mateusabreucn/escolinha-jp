import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { adminEmail, adminPassword, inviteToken, panel } from '../support/accounts.js';

const coachPassword = 'Treino-Treino-1';

async function logIn(page: Page, email: string, password: string) {
  await page.goto(`${panel}/entrar`);
  await page.getByLabel('E-mail').fill(email);
  await page.getByLabel('Senha').fill(password);
  await page.getByRole('button', { name: 'Entrar' }).click();
}

/** Clicks a nav link; on the phone the items past the fourth sit behind "Mais". */
async function openFromNav(page: Page, name: string) {
  const more = page.getByRole('button', { name: 'Mais' });
  if (await more.isVisible()) {
    await more.click();
    await page.getByRole('dialog', { name: 'Mais opções' }).getByRole('link', { name }).click();
    return;
  }
  await page.getByRole('link', { name }).click();
}

// One invited coach per run of this file, so the mobile and desktop projects never collide.
test.describe.configure({ mode: 'serial' });
test.describe('access: invite to first login', () => {
  const coachName = 'Treinador Teste';
  const coachEmail = `treinador-${randomUUID()}@example.org`;

  test('an admin logs in and invites a user as Treinador(a)', async ({ page }) => {
    await logIn(page, adminEmail, adminPassword);
    await expect(page.getByRole('heading', { name: 'Início' })).toBeVisible();

    await openFromNav(page, 'Usuários');
    await page.getByRole('button', { name: 'Novo usuário' }).click();
    const dialog = page.getByRole('dialog', { name: 'Convidar usuário' });
    await dialog.getByLabel('Nome completo').fill(coachName);
    await dialog.getByLabel('E-mail').fill(coachEmail);

    await dialog.getByRole('button', { name: 'Enviar convite' }).click();
    await expect(dialog.getByRole('alert')).toHaveText('Escolha pelo menos um papel.');

    await dialog.getByLabel('Treinador(a)').check();
    await dialog.getByRole('button', { name: 'Enviar convite' }).click();
    await expect(dialog).toBeHidden();
    // On a reused database the list spans pages, so look the new user up instead of paging.
    await page.getByLabel('Buscar por nome ou e-mail').fill(coachEmail);
    await expect(page.getByText(coachEmail)).toBeVisible();
  });

  test('the invited user opens the invite link, sets a password and lands on home', async ({
    page,
  }) => {
    const token = await inviteToken(coachEmail);
    expect(token).not.toBeNull();
    await page.goto(`${panel}/convite#token=${token}`);
    await page.getByLabel('Nova senha', { exact: true }).fill(coachPassword);
    await page.getByLabel('Confirmar nova senha').fill(coachPassword);
    await page.getByRole('button', { name: 'Criar senha e entrar' }).click();
    await expect(page).toHaveURL(`${panel}/`);
    await expect(page.getByRole('heading', { name: 'Início' })).toBeVisible();
  });

  test('the new user logs in and is kept out of Usuários', async ({ page }) => {
    await logIn(page, coachEmail, coachPassword);
    await expect(page.getByRole('heading', { name: 'Início' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Usuários' })).toHaveCount(0);

    await page.goto(`${panel}/usuarios`);
    await expect(page.getByText('Você não tem permissão para ver esta página.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Novo usuário' })).toHaveCount(0);
  });

  test('a wrong password shows the pt-BR error', async ({ page }) => {
    await logIn(page, coachEmail, 'Senha-Errada-9');
    await expect(page.getByRole('alert')).toHaveText('E-mail ou senha incorretos.');
    await expect(page).toHaveURL(`${panel}/entrar`);
  });
});
