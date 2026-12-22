import { randomUUID } from 'node:crypto';
import { expect, test, type APIRequestContext, type Browser } from '@playwright/test';
import { adminStatePath, panel } from '../support/accounts.js';
import { choose, expectNoNavLink, openFromNav } from '../support/panel.js';
import {
  adminApi,
  apiAs,
  clientAddress,
  expectJson,
  invitedCoach,
  minorWithGuardian,
  type Session,
} from '../support/setup.js';

const coachPassword = 'Treino-Treino-1';
const guardianPassword = 'Familia-Familia-1';

// Unique per run of this file: the mobile and desktop projects, and a reused database, never collide.
const run = randomUUID().slice(0, 8);
const address = clientAddress();

interface VariantSnapshot {
  id: string;
  label: string;
  quantity: number;
  minQuantity: number;
}

interface ItemSnapshot {
  id: string;
  name: string;
  variants: VariantSnapshot[];
}

interface MovementsPage {
  items: { id: string; delta: number }[];
  nextCursor: string | null;
}

async function stateOf(api: APIRequestContext): Promise<Session> {
  const state = await api.storageState();
  await api.dispose();
  return state;
}

function saved(session: Session | null): Session {
  if (session === null) throw new Error('No saved session: setup did not run.');
  return session;
}

/** A page that is already signed in. The login route allows ten tries a minute per address. */
async function signedIn(browser: Browser, session: Session | null, path = '/') {
  const context = await browser.newContext({
    extraHTTPHeaders: address,
    storageState: saved(session),
  });
  const page = await context.newPage();
  await page.goto(`${panel}${path}`);
  return page;
}

async function fetchItem(itemId: string): Promise<ItemSnapshot> {
  const admin = await adminApi(address);
  try {
    return await expectJson<ItemSnapshot>(await admin.get(`/api/inventory/items/${itemId}`), 200);
  } finally {
    await admin.dispose();
  }
}

async function sumVariantLedger(variantId: string): Promise<number> {
  const admin = await adminApi(address);
  try {
    let total = 0;
    let cursor: string | null = null;
    do {
      const page: MovementsPage = await expectJson<MovementsPage>(
        await admin.get('/api/inventory/movements', {
          params: { variantId, ...(cursor !== null && { cursor }) },
        }),
        200,
      );
      for (const movement of page.items) total += movement.delta;
      cursor = page.nextCursor;
    } while (cursor !== null);
    return total;
  } finally {
    await admin.dispose();
  }
}

test.describe.configure({ mode: 'serial' });
test.describe('inventory and loans: catalog, stock, loans, family view, low stock, coach isolation and ledger', () => {
  const itemName = `Uniforme oficial ${run}`;
  const coachName = `Treinador Estoque ${run}`;
  const athleteName = `Lívia Uniforme ${run}`;
  const guardianName = `Renata Mãe ${run}`;
  const otherAthleteName = `Caio Externo ${run}`;
  const otherGuardianName = `Sandra Externa ${run}`;
  const loanNote = `Kit competição ${run}`;
  const lossNote = `Extraviado na viagem ${run}`;

  let coachSession: Session | null = null;
  let guardianSession: Session | null = null;
  let otherGuardianSession: Session | null = null;
  let athleteId = '';
  let otherAthleteId = '';
  let itemId = '';
  let loanId = '';

  test.beforeAll(async () => {
    const coach = await invitedCoach(address, {
      fullName: coachName,
      email: `treinador-estoque-${run}@example.org`,
      password: coachPassword,
    });
    coachSession = await stateOf(coach);

    const family = await minorWithGuardian(address, {
      athleteName,
      guardianName,
      guardianEmail: `mae-estoque-${run}@example.org`,
      guardianPassword,
    });
    athleteId = family.athleteId;
    guardianSession = await stateOf(family.session);

    const other = await minorWithGuardian(address, {
      athleteName: otherAthleteName,
      guardianName: otherGuardianName,
      guardianEmail: `mae-externa-estoque-${run}@example.org`,
      guardianPassword,
    });
    otherAthleteId = other.athleteId;
    otherGuardianSession = await stateOf(other.session);
  });

  test.afterAll(async () => {
    // Deactivate the test item so repeat runs do not accumulate low-stock alerts.
    if (itemId) {
      const admin = await adminApi(address);
      await admin.post(`/api/inventory/items/${itemId}/deactivate`);
      await admin.dispose();
    }
  });

  test('management creates a loanable item with sizes and a minimum, stocks it, lends a uniform to an athlete, and the quantity drops by the loan', async ({
    browser,
  }) => {
    const page = await signedIn(browser, adminStatePath, '/');
    await expect(page.getByRole('heading', { name: 'Início', level: 1 })).toBeVisible();
    await openFromNav(page, 'Estoque');
    await expect(page.getByRole('heading', { name: 'Estoque', level: 1 })).toBeVisible();

    await page
      .getByRole('group', { name: 'Estoque', exact: true })
      .getByRole('button', { name: 'Novo item' })
      .click();
    const createDialog = page.getByRole('dialog', { name: 'Novo item' });
    await expect(createDialog).toBeVisible();

    await createDialog.getByLabel('Nome', { exact: true }).fill(itemName);
    await createDialog.getByRole('checkbox', { name: 'Só empréstimo', exact: true }).check();

    await createDialog.getByLabel('Tamanho / variação 1', { exact: true }).fill('M');
    await createDialog.getByLabel('Quantidade inicial 1', { exact: true }).fill('0');
    await createDialog.getByLabel('Quantidade mínima 1', { exact: true }).fill('4');

    await createDialog.getByRole('button', { name: 'Adicionar variação' }).click();
    await createDialog.getByLabel('Tamanho / variação 2', { exact: true }).fill('P');
    await createDialog.getByLabel('Quantidade inicial 2', { exact: true }).fill('5');
    await createDialog.getByLabel('Quantidade mínima 2', { exact: true }).fill('2');

    await createDialog.getByRole('button', { name: 'Salvar', exact: true }).click();
    await expect(createDialog).toHaveCount(0);

    const itemLink = page.getByRole('link', { name: itemName, exact: true });
    await expect(itemLink).toBeVisible();
    await itemLink.click();

    await expect(page).toHaveURL(/\/estoque\/itens\/[0-9a-f-]{36}$/);
    itemId = new URL(page.url()).pathname.split('/').at(-1) ?? '';
    await expect(page.getByRole('heading', { name: itemName, level: 1 })).toBeVisible();

    // Stock variant M with +5 units (purchase).
    await page.getByRole('button', { name: 'Registrar movimentação de M' }).click();
    const moveDialog = page.getByRole('dialog', { name: 'Registrar movimentação' });
    await expect(moveDialog).toBeVisible();
    await moveDialog.getByLabel('Quantidade', { exact: true }).fill('5');
    await moveDialog.getByRole('button', { name: 'Registrar', exact: true }).click();
    await expect(moveDialog).toHaveCount(0);

    await expect
      .poll(async () => (await fetchItem(itemId)).variants.find((v) => v.label === 'M')?.quantity)
      .toBe(5);

    // Lend 3 units of size M to the athlete.
    await page.getByRole('button', { name: 'Emprestar', exact: true }).click();
    const lendDialog = page.getByRole('dialog', { name: 'Emprestar uniforme' });
    await expect(lendDialog).toBeVisible();

    await lendDialog.getByLabel('Buscar atleta por nome', { exact: true }).fill(athleteName);
    const athleteSelect = lendDialog.getByLabel('Atleta', { exact: true });
    await choose(athleteSelect, { label: athleteName });

    await choose(lendDialog.getByLabel('Item / tamanho', { exact: true }), {
      label: `${itemName} — M (disponível: 5)`,
    });
    await lendDialog.getByLabel('Quantidade', { exact: true }).fill('3');
    await lendDialog.getByLabel('Observação (opcional)', { exact: true }).fill(loanNote);
    await lendDialog.getByRole('button', { name: 'Emprestar', exact: true }).click();
    await expect(lendDialog).toHaveCount(0);

    // Stock of M dropped by 3 (5 -> 2).
    await expect
      .poll(async () => (await fetchItem(itemId)).variants.find((v) => v.label === 'M')?.quantity)
      .toBe(2);

    const admin = await adminApi(address);
    const loans = await expectJson<{ items: { id: string }[] }>(
      await admin.get('/api/loans', { params: { itemId, athleteId, status: 'open' } }),
      200,
    );
    expect(loans.items).toHaveLength(1);
    loanId = loans.items[0]?.id ?? '';
    await admin.dispose();

    await page.context().close();
  });

  test('athlete family sees the loan in Minha área → Uniformes; another family has no Uniformes tab', async ({
    browser,
  }) => {
    const familyPage = await signedIn(browser, guardianSession, `/minha-area/${athleteId}`);
    await expect(familyPage.getByRole('heading', { name: athleteName, level: 1 })).toBeVisible();

    const uniformsTab = familyPage.getByRole('tab', { name: 'Uniformes', exact: true });
    await expect(uniformsTab).toBeVisible();
    await uniformsTab.click();

    const panelRegion = familyPage.getByRole('tabpanel', { name: 'Uniformes' });
    const openRegion = panelRegion.getByRole('region', { name: 'Em aberto' });
    await expect(openRegion).toBeVisible();
    await expect(openRegion).toContainText(itemName);
    await expect(openRegion).toContainText('Tamanho: M · 3 un.');
    await expect(openRegion).toContainText(loanNote);
    await expect(panelRegion.getByRole('button')).toHaveCount(0);
    await familyPage.context().close();

    const otherPage = await signedIn(
      browser,
      otherGuardianSession,
      `/minha-area/${otherAthleteId}`,
    );
    await expect(
      otherPage.getByRole('heading', { name: otherAthleteName, level: 1 }),
    ).toBeVisible();
    await expect(otherPage.getByRole('tab', { name: 'Dados', exact: true })).toBeVisible();
    await expect(otherPage.getByRole('tab', { name: 'Uniformes', exact: true })).toHaveCount(0);
    await otherPage.context().close();
  });

  test('a partial return keeps the loan open, over-return is refused, and a loss closes it without changing stock', async ({
    browser,
  }) => {
    const page = await signedIn(browser, adminStatePath, '/estoque?aba=emprestimos');
    await expect(page.getByRole('heading', { name: 'Estoque', level: 1 })).toBeVisible();

    // On a phone the filters beyond the search sit in the "Filtros" disclosure.
    const filtersToggle = page.getByRole('button', { name: 'Filtros', exact: true });
    if (await filtersToggle.isVisible()) await filtersToggle.click();

    const itemFilter = page.getByLabel('Item', { exact: true });
    await choose(itemFilter, { label: itemName });

    await expect(page.getByRole('link', { name: athleteName })).toBeVisible();

    // Try returning more than what is out (4 > 3): refused in UI and API.
    await page.getByRole('button', { name: 'Devolver', exact: true }).click();
    const returnDialog = page.getByRole('dialog', { name: 'Devolver uniforme' });
    await expect(returnDialog).toBeVisible();

    await returnDialog.getByLabel('Quantidade a devolver', { exact: true }).fill('4');
    await returnDialog.getByRole('button', { name: 'Confirmar devolução', exact: true }).click();
    await expect(returnDialog.getByRole('alert')).toContainText(
      'A quantidade informada é maior do que a que ainda está emprestada.',
    );

    const admin = await adminApi(address);
    const overReturn = await expectJson<{ error: { code: string } }>(
      await admin.post(`/api/loans/${loanId}/return`, { data: { quantity: 4 } }),
      409,
    );
    expect(overReturn.error.code).toBe('loan_over_return');
    await admin.dispose();

    // Partial return of 1 unit keeps the loan open and increases stock (2 -> 3).
    await returnDialog.getByLabel('Quantidade a devolver', { exact: true }).fill('1');
    await returnDialog.getByRole('button', { name: 'Confirmar devolução', exact: true }).click();
    await expect(returnDialog).toHaveCount(0);

    await expect(page.getByText('devolvidos 1 de 3')).toBeVisible();
    // The "Situação" filter shows the same words: look for the badge (a pill), not the field.
    await expect(page.locator('span.rounded-full', { hasText: /^Em aberto$/ })).toBeVisible();
    await expect
      .poll(async () => (await fetchItem(itemId)).variants.find((v) => v.label === 'M')?.quantity)
      .toBe(3);

    // Mark the remaining 2 units as lost: closes the loan without changing stock (stays 3).
    await page.getByRole('button', { name: 'Perdido', exact: true }).click();
    const lostDialog = page.getByRole('dialog', { name: 'Registrar perda' });
    await expect(lostDialog).toBeVisible();
    await expect(lostDialog.getByLabel('Quantidade perdida', { exact: true })).toHaveValue('2');
    await lostDialog.getByLabel('Observação', { exact: true }).fill(lossNote);
    await lostDialog.getByRole('button', { name: 'Registrar perda', exact: true }).click();
    await expect(lostDialog).toHaveCount(0);

    // The item filter is still set, so the empty list says nothing matches it.
    await expect(page.getByText('Nenhum resultado para os filtros aplicados.')).toBeVisible();

    await choose(page.getByLabel('Situação', { exact: true }), { value: 'all' });
    await expect(page.getByText('Encerrado', { exact: true })).toBeVisible();
    await expect(page.getByText('devolvidos 1 de 3 · perdidos 2')).toBeVisible();

    expect((await fetchItem(itemId)).variants.find((v) => v.label === 'M')?.quantity).toBe(3);
    await page.context().close();

    // Family now sees the loan under Encerrados.
    const familyPage = await signedIn(
      browser,
      guardianSession,
      `/minha-area/${athleteId}?aba=uniformes`,
    );
    const closedRegion = familyPage
      .getByRole('tabpanel', { name: 'Uniformes' })
      .getByRole('region', { name: 'Encerrados' });
    await expect(closedRegion).toBeVisible();
    await expect(closedRegion).toContainText(itemName);
    await expect(closedRegion).toContainText('Encerrado');
    await expect(closedRegion).toContainText('devolvidos 1 de 3 · perdidos 2');
    await expect(
      familyPage.getByRole('tabpanel', { name: 'Uniformes' }).getByRole('region', {
        name: 'Em aberto',
      }),
    ).toHaveCount(0);
    await familyPage.context().close();
  });

  test('a variant below its minimum appears in Estoque baixo and on the Início card, and the ledger total equals the quantity', async ({
    browser,
  }) => {
    const page = await signedIn(browser, adminStatePath, '/estoque?aba=baixo');
    await expect(page.getByRole('heading', { name: 'Estoque', level: 1 })).toBeVisible();

    // Variant M has quantity 3 < minQuantity 4 (Falta 1); variant P has 5 >= 2 so only M appears.
    const lowStockEntry = page
      .locator('li, tr')
      .filter({ has: page.getByRole('link', { name: itemName, exact: true }) });
    await expect(lowStockEntry).toHaveCount(1);
    await expect(lowStockEntry).toContainText('M');
    await expect(lowStockEntry).toContainText('Falta 1');

    // Início shows the low-stock card and links back to Estoque baixo.
    await openFromNav(page, 'Início');
    await expect(page.getByRole('heading', { name: 'Início', level: 1 })).toBeVisible();
    await expect(page.getByRole('heading', { name: /^Estoque baixo: [1-9]\d*$/ })).toBeVisible();
    await page.getByRole('link', { name: 'Ver estoque baixo', exact: true }).click();
    await expect(page).toHaveURL(/\/estoque\?aba=baixo$/);
    await expect(page.getByRole('link', { name: itemName })).toBeVisible();
    await page.context().close();

    // Ledger sum equals variant quantity for every variant of the item.
    const item = await fetchItem(itemId);
    expect(item.variants).toHaveLength(2);
    for (const variant of item.variants) {
      const ledgerTotal = await sumVariantLedger(variant.id);
      expect(ledgerTotal, `ledger sum for variant ${variant.label}`).toBe(variant.quantity);
    }
  });

  test('a coach has no Estoque entry and the direct route shows the forbidden view', async ({
    browser,
  }) => {
    const page = await signedIn(browser, coachSession, '/');
    await expect(page.getByRole('heading', { name: 'Início', level: 1 })).toBeVisible();
    await expectNoNavLink(page, 'Estoque');
    await expect(page.getByRole('heading', { name: /^Estoque baixo/ })).toHaveCount(0);

    await page.goto(`${panel}/estoque`);
    await expect(page.getByText('Você não tem permissão para ver esta página.')).toBeVisible();

    await page.goto(`${panel}/estoque/itens/${itemId}`);
    await expect(page.getByText('Você não tem permissão para ver esta página.')).toBeVisible();
    await page.context().close();

    const coachApi = await apiAs(address, saved(coachSession));
    const denied = await coachApi.get('/api/inventory/items');
    expect(denied.status()).toBe(403);
    await coachApi.dispose();
  });
});
