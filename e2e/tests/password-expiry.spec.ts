import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { expirePassword, panel } from '../support/accounts.js';
import { clientAddress, invitedCoach } from '../support/setup.js';

const oldPassword = 'Antiga-Senha-1';
const newPassword = 'Nova-Senha-2';

// Its own client address, so this spec's login doesn't count against the other specs' limits.
const address = clientAddress();

test('an expired password is changed before anything else, then home opens', async ({ page }) => {
  // Unique per test: the mobile and desktop projects, and a reused database, never collide.
  const email = `senha-${randomUUID()}@example.org`;
  const api = await invitedCoach(address, {
    fullName: 'Treinador da Senha',
    email,
    password: oldPassword,
  });
  await api.dispose();
  await expirePassword(email);

  await page.setExtraHTTPHeaders(address);
  await page.goto(`${panel}/entrar`);
  await page.getByLabel('E-mail').fill(email);
  await page.getByLabel('Senha', { exact: true }).fill(oldPassword);
  await page.getByRole('button', { name: 'Entrar' }).click();

  const expired = page.getByText('Sua senha expirou. Crie uma nova senha para continuar.');
  await expect(page).toHaveURL(`${panel}/senha-expirada`);
  await expect(expired).toBeVisible();
  // A typed address leads back here.
  await page.goto(`${panel}/mural`);
  await expect(page).toHaveURL(`${panel}/senha-expirada`);
  await expect(expired).toBeVisible();

  await page.getByLabel('Senha atual').fill(oldPassword);
  await page.getByLabel('Nova senha', { exact: true }).fill(newPassword);
  await page.getByLabel('Confirmar nova senha').fill(newPassword);
  await page.getByRole('button', { name: 'Salvar nova senha' }).click();

  await expect(page).toHaveURL(`${panel}/`);
  await expect(page.getByRole('heading', { level: 1, name: /^Olá/ })).toBeVisible();
  await expect(page.getByText('Senha alterada.')).toBeVisible();
  // The same session, read again from the API.
  await page.reload();
  await expect(page.getByRole('heading', { level: 1, name: /^Olá/ })).toBeVisible();
  await expect(page).toHaveURL(`${panel}/`);
});
