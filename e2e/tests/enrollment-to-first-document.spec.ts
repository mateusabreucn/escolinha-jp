import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import {
  expect,
  test,
  type Browser,
  type BrowserContextOptions,
  type Page,
} from '@playwright/test';
import { adminStatePath, inviteToken, panel, randomCpf } from '../support/accounts.js';
import { choose, openFromNav } from '../support/panel.js';

const pdf = fileURLToPath(new URL('../fixtures/documento.pdf', import.meta.url));
const identityType = 'Documento de identidade do atleta';
const residenceType = 'Comprovante de residência';

const guardianPassword = 'Familia-Familia-1';
const coachPassword = 'Treino-Treino-1';

// Unique per run of this file: the mobile and desktop projects, and a reused database, never collide.
const run = randomUUID().slice(0, 8);
const athleteFirstName = 'Joana';
const athleteName = `${athleteFirstName} Fluxo ${run}`;
const guardianName = `Maria Responsavel ${run}`;
const guardianEmail = `responsavel-${run}@example.org`;
const coachEmail = `treinador-fluxo-${run}@example.org`;
const athleteCpf = randomCpf();
const guardianCpf = randomCpf();

const birthDate = `${new Date().getFullYear() - 10}-06-15`;

type Session = NonNullable<BrowserContextOptions['storageState']>;

let protocol = '';
// The session the invite gave the guardian; reused so the family never logs in again.
let guardianSession: Session | null = null;

/** A page that is already signed in. The login route allows ten tries a minute per address. */
async function signedIn(browser: Browser, session: Session | null) {
  if (session === null) throw new Error('No saved session: an earlier test did not run.');
  const context = await browser.newContext({ storageState: session });
  const page = await context.newPage();
  await page.goto(`${panel}/`);
  return page;
}

/**
 * Approves one document of the review queue. The queue is paged, 25 to a page, and a reused
 * database (or the other project running at the same time) keeps other documents in it, so the item
 * can be on any page: walk the pages until it shows up.
 */
async function approveInQueue(page: Page, documentName: string) {
  await page.goto(`${panel}/documentos`);
  const list = page.getByRole('table', { name: 'Documentos para análise' });
  const item = list.getByRole('row', { name: documentName });
  const nextPage = page.getByRole('button', { name: 'Próxima' });
  await expect(list).toBeVisible();
  for (let current = 1; ; current++) {
    // The list is dimmed while the next page loads, so only a settled list is read.
    await expect(list).not.toHaveClass(/opacity-60/);
    if (await item.isVisible()) break;
    if (!(await nextPage.isVisible()) || !(await nextPage.isEnabled())) {
      throw new Error(`"${documentName}" is on none of the ${current} pages of the review queue.`);
    }
    await nextPage.click();
    await expect(page.getByText(new RegExp(`^Página ${current + 1} de `))).toBeVisible();
  }
  await item.getByRole('button', { name: 'Aprovar' }).click();
  await expect(item).toBeHidden();
}

async function next(page: Page, heading: string) {
  await page.getByRole('button', { name: 'Avançar' }).click();
  await expect(page.getByRole('heading', { name: heading })).toBeVisible();
}

async function fillEnrollment(page: Page) {
  await page.goto(`${panel}/inscricao`);
  await expect(page.getByRole('heading', { name: 'Atleta' })).toBeVisible();
  await page.getByLabel('Nome completo').fill(athleteName);
  await page.getByLabel('CPF', { exact: true }).fill(athleteCpf);
  await page.getByLabel('Data de nascimento').fill(birthDate);
  await choose(page.getByLabel('Sexo'), { label: 'Feminino' });
  await page.getByLabel('Telefone', { exact: true }).fill('64999990000');
  await next(page, 'Endereço');

  await page.getByLabel('CEP').fill('75900000');
  await page.getByLabel('Rua').fill('Rua das Palmeiras');
  await page.getByLabel('Número').fill('100');
  await page.getByLabel('Bairro').fill('Centro');
  await page.getByLabel('Cidade').fill('Rio Verde');
  await choose(page.getByLabel('Estado (UF)'), { value: 'GO' });
  await next(page, 'Escola');

  await next(page, 'Saúde');
  await page.getByLabel('Nome do contato de emergência').fill('Tia Contato');
  await page.getByLabel('Telefone do contato de emergência').fill('64988880000');
  await next(page, 'Responsáveis');

  await page.getByRole('button', { name: 'Adicionar responsável' }).click();
  await page.getByLabel('Nome do responsável').fill(guardianName);
  await page.getByLabel('CPF do responsável').fill(guardianCpf);
  await choose(page.getByLabel('Parentesco'), { label: 'Mãe' });
  await page.getByLabel('Telefone do responsável').fill('64977770000');
  await page.getByLabel('E-mail do responsável (opcional)').fill(guardianEmail);
  await next(page, 'Modalidades e tamanhos');

  await next(page, 'Socioeconômico');
  await next(page, 'Consentimentos');
  await page.getByLabel(/Li e concordo com os Termos de Uso/).check();
  await next(page, 'Documentos');

  await page.getByLabel(identityType).setInputFiles(pdf);
  await expect(page.getByText('documento.pdf')).toBeVisible();
  await next(page, 'Revisão');
}

// One family per run of this file: each step needs the one before it.
test.describe.configure({ mode: 'serial' });
test.describe('enrollment to approval to the guardian first document', () => {
  test('a visitor enrolls a minor with one guardian and gets the protocol', async ({ page }) => {
    await fillEnrollment(page);
    await page.getByRole('button', { name: 'Enviar inscrição' }).click();

    await expect(page.getByRole('heading', { name: 'Inscrição enviada' })).toBeVisible();
    protocol = (
      await page
        .getByText(/^[A-Z]+-[\w-]+$/)
        .first()
        .innerText()
    ).trim();
    expect(protocol).not.toBe('');
  });

  test('the admin sees both people as new in the preview and approves', async ({ browser }) => {
    const page = await signedIn(browser, adminStatePath);
    await expect(page.getByRole('heading', { level: 1, name: /^Olá/ })).toBeVisible();
    await openFromNav(page, 'Inscrições');
    await page.getByLabel('Buscar por nome, CPF ou protocolo').fill(athleteName);
    await page.getByRole('link', { name: athleteName }).click();
    await expect(page.getByRole('heading', { name: `Inscrição ${protocol}` })).toBeVisible();

    await page.getByRole('button', { name: 'Aprovar' }).click();
    const dialog = page.getByRole('dialog', { name: 'Aprovar inscrição' });
    await expect(
      dialog.getByRole('group', { name: `Atleta: ${athleteName}` }).getByText('Nova pessoa'),
    ).toBeVisible();
    await expect(
      dialog.getByRole('group', { name: `Responsável: ${guardianName}` }).getByText('Nova pessoa'),
    ).toBeVisible();
    await expect(dialog.getByText(identityType)).toBeVisible();

    await dialog.getByRole('button', { name: 'Confirmar aprovação' }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByText(/Inscrição aprovada\. Matrícula/)).toBeVisible();
    await page.context().close();
  });

  test('the guardian opens the invite link, sets a password and lands in the area', async ({
    page,
  }) => {
    const token = await inviteToken(guardianEmail);
    expect(token).not.toBeNull();
    await page.goto(`${panel}/convite#token=${token}`);
    await page.getByLabel('Nova senha', { exact: true }).fill(guardianPassword);
    await page.getByLabel('Confirmar nova senha').fill(guardianPassword);
    await page.getByRole('button', { name: 'Criar senha e entrar' }).click();
    await expect(page).toHaveURL(/\/minha-area\/[0-9a-f-]{36}$/);
    await expect(page.getByRole('combobox', { name: 'Área' })).toContainText(
      `Área de ${athleteFirstName}`,
    );
    await expect(page.getByRole('heading', { name: athleteName })).toBeVisible();
    guardianSession = await page.context().storageState();
  });

  test('the guardian sends a document and it waits for review', async ({ browser }) => {
    const page = await signedIn(browser, guardianSession);
    await page.getByRole('tab', { name: 'Documentos' }).click();

    // The file sent with the enrollment already sits in the folder, waiting for review.
    const identity = page.getByRole('listitem', { name: identityType });
    await expect(identity.getByText('Aguardando análise', { exact: true })).toBeVisible();
    await expect(identity.getByText('documento.pdf')).toBeVisible();

    const row = page.getByRole('listitem', { name: residenceType });
    await expect(row.getByText('Não enviado', { exact: true })).toBeVisible();
    await row.getByLabel(`Enviar arquivo de ${residenceType}`).setInputFiles(pdf);
    await expect(row.getByText('Aguardando análise', { exact: true })).toBeVisible();
    await expect(row.getByText('documento.pdf')).toBeVisible();
    await page.context().close();
  });

  test('the admin approves the document in the review queue', async ({ browser }) => {
    const page = await signedIn(browser, adminStatePath);
    await openFromNav(page, 'Documentos');
    await approveInQueue(page, `${athleteName}: ${residenceType}`);
    // The file sent with the enrollment is cleared too, so a reused database never piles up.
    await approveInQueue(page, `${athleteName}: ${identityType}`);
    await page.context().close();
  });

  test('the guardian sees the approved document in the folder', async ({ browser }) => {
    const page = await signedIn(browser, guardianSession);
    await page.getByRole('tab', { name: 'Documentos' }).click();
    const row = page.getByRole('listitem', { name: residenceType });
    await expect(row.getByText('Aprovado', { exact: true })).toBeVisible();
    await page.context().close();
  });

  test('a coach is kept out of Inscrições and sees only coached athletes', async ({ browser }) => {
    const admin = await signedIn(browser, adminStatePath);
    await openFromNav(admin, 'Usuários');
    await admin.getByRole('button', { name: 'Novo usuário' }).click();
    const invite = admin.getByRole('dialog', { name: 'Convidar usuário' });
    await invite.getByLabel('Nome completo').fill('Treinador Fluxo');
    await invite.getByLabel('E-mail').fill(coachEmail);
    await invite.getByLabel('Treinador(a)').check();
    await invite.getByRole('button', { name: 'Enviar convite' }).click();
    await expect(invite).toBeHidden();
    await admin.context().close();

    const token = await inviteToken(coachEmail);
    expect(token).not.toBeNull();
    const coach = await (await browser.newContext()).newPage();
    await coach.goto(`${panel}/convite#token=${token}`);
    await coach.getByLabel('Nova senha', { exact: true }).fill(coachPassword);
    await coach.getByLabel('Confirmar nova senha').fill(coachPassword);
    await coach.getByRole('button', { name: 'Criar senha e entrar' }).click();
    await expect(coach.getByRole('heading', { level: 1, name: /^Olá/ })).toBeVisible();
    await expect(coach.getByRole('link', { name: 'Inscrições' })).toHaveCount(0);
    // This coach has no group yet, so "Atletas" opens on its empty state, not on the athletes.
    await openFromNav(coach, 'Atletas');
    await expect(coach.getByText('Você ainda não tem atletas.')).toBeVisible();
    await expect(coach.getByText(athleteName)).toHaveCount(0);

    await coach.goto(`${panel}/inscricoes`);
    await expect(coach.getByText('Você não tem permissão para ver esta página.')).toBeVisible();
    await coach.context().close();
  });
});
