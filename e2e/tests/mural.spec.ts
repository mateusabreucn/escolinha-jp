import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { expect, test, type APIRequestContext, type Browser } from '@playwright/test';
import { adminStatePath, panel } from '../support/accounts.js';
import { choose, openFromNav } from '../support/panel.js';
import {
  adminApi,
  apiAs,
  clientAddress,
  expectJson,
  invitedCoach,
  markPostsSeen,
  minorWithGuardian,
  type Session,
} from '../support/setup.js';

const coachPassword = 'Treino-Treino-1';
const guardianPassword = 'Familia-Familia-1';
const photo = fileURLToPath(new URL('../fixtures/foto.png', import.meta.url));

// Unique per run of this file: the mobile and desktop projects, and a reused database, never collide.
const run = randomUUID().slice(0, 8);
const address = clientAddress();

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

test.describe.configure({ mode: 'serial' });
test.describe('mural: group post, isolation, coach restrictions, poll and public switch', () => {
  const groupName = `Grupo Mural ${run}`;
  const coachName = `Treinador Mural ${run}`;
  const athleteName = `Clara Mural ${run}`;
  const guardianName = `Helena Mãe ${run}`;
  const otherAthleteName = `Bia Externa ${run}`;
  const otherGuardianName = `Lúcia Externa ${run}`;

  let coachSession: Session | null = null;
  let guardianSession: Session | null = null;
  let otherGuardianSession: Session | null = null;
  let groupId = '';
  let athleteId = '';
  let otherAthleteId = '';

  test.beforeAll(async () => {
    const coach = await invitedCoach(address, {
      fullName: coachName,
      email: `treinador-mural-${run}@example.org`,
      password: coachPassword,
    });
    const group = await expectJson<{ id: string }>(
      await coach.post('/api/groups', { data: { name: groupName } }),
      201,
    );
    groupId = group.id;

    const family = await minorWithGuardian(address, {
      athleteName,
      guardianName,
      guardianEmail: `mae-mural-${run}@example.org`,
      guardianPassword,
    });
    athleteId = family.athleteId;
    guardianSession = await stateOf(family.session);
    await expectJson(
      await coach.post(`/api/groups/${group.id}/members`, { data: { athleteIds: [athleteId] } }),
      200,
    );
    coachSession = await stateOf(coach);

    // Another family, never in the group.
    const other = await minorWithGuardian(address, {
      athleteName: otherAthleteName,
      guardianName: otherGuardianName,
      guardianEmail: `mae-externa-mural-${run}@example.org`,
      guardianPassword,
    });
    otherAthleteId = other.athleteId;
    otherGuardianSession = await stateOf(other.session);
  });

  test('management creates an important post with an image for a group; target family sees it with badge and Novo, comments and likes; outsider never sees it', async ({
    browser,
  }) => {
    const postTitle = `Aviso de treino ${run}`;
    const imageCaption = `Pista pronta ${run}`;
    const commentBody = `Estaremos presentes no treino ${run}!`;

    // Clear any pre-existing unread baseline so the badge reflects only this post.
    await markPostsSeen(address, saved(guardianSession));
    await markPostsSeen(address, saved(otherGuardianSession));

    // Management visits Início first to prime the highlights cache, then publishes an important
    // post with an image aimed at the group and confirms Início refreshes immediately.
    const adminPage = await signedIn(browser, adminStatePath, '/');
    await expect(adminPage.getByRole('heading', { name: 'Início', level: 1 })).toBeVisible();
    await openFromNav(adminPage, 'Mural');
    await adminPage.getByRole('link', { name: 'Novo post' }).click();
    await expect(
      adminPage.getByRole('heading', { name: 'Nova publicação', level: 1 }),
    ).toBeVisible();

    await adminPage.getByLabel('Título', { exact: true }).fill(postTitle);
    await adminPage
      .getByLabel('Texto', { exact: true })
      .fill('Tragam **garrafa de água** e tênis de corrida.');
    await adminPage.getByLabel(/Adicionar imagem/i).setInputFiles(photo);
    await adminPage.getByLabel('Legenda da imagem 1').fill(imageCaption);
    await adminPage.getByRole('checkbox', { name: groupName, exact: true }).check();
    await adminPage.getByRole('checkbox', { name: 'Importante', exact: true }).check();
    await adminPage.getByRole('button', { name: 'Publicar', exact: true }).click();

    await expect(adminPage).toHaveURL(/\/mural$/);
    const adminCard = adminPage.getByRole('listitem', { name: postTitle });
    await expect(adminCard).toBeVisible();
    await adminCard.getByRole('link', { name: postTitle }).click();
    await expect(adminPage).toHaveURL(/\/mural\/[0-9a-f-]{36}$/);
    const postId = new URL(adminPage.url()).pathname.split('/').at(-1) ?? '';

    // Navigating back to Início in the same SPA session must show the new highlight immediately.
    await openFromNav(adminPage, 'Início');
    const highlights = adminPage.getByRole('region', { name: 'Avisos em destaque' });
    await expect(highlights).toBeVisible();
    await expect(highlights.getByRole('link', { name: new RegExp(postTitle) })).toBeVisible();
    await adminPage.context().close();

    // Target family sees the unread badge on Mural before opening it.
    const familyPage = await signedIn(browser, guardianSession, `/minha-area/${athleteId}`);
    const muralLinkWithBadge = familyPage.getByRole('link', { name: 'Mural 1 publicação nova' });
    await expect(muralLinkWithBadge).toBeVisible();
    await muralLinkWithBadge.click();

    await expect(familyPage).toHaveURL(/\/mural$/);
    const familyHighlights = familyPage.getByRole('region', { name: 'Avisos em destaque' });
    await expect(familyHighlights).toBeVisible();
    await expect(familyHighlights.getByRole('link', { name: new RegExp(postTitle) })).toBeVisible();
    await expect(familyPage.getByRole('heading', { name: 'Hoje', level: 2 })).toBeVisible();
    await expect(familyPage.getByText('Você já viu tudo')).toBeVisible();

    const todayList = familyPage.getByRole('list', { name: 'Hoje' });
    const familyCard = todayList.getByRole('listitem', { name: postTitle });
    await expect(familyCard).toBeVisible();
    await expect(familyCard.getByText('Novo', { exact: true })).toBeVisible();
    await expect(familyCard.getByRole('img', { name: imageCaption })).toBeVisible();

    // Opening the Mural calls POST /api/posts/seen and clears the badge.
    await expect(familyPage.getByRole('link', { name: 'Mural', exact: true })).toBeVisible();

    // Open the post, verify the image loaded, like and comment.
    await familyCard.getByRole('link', { name: postTitle }).click();
    await expect(familyPage).toHaveURL(new RegExp(`/mural/${postId}$`));
    const postImg = familyPage.getByRole('img', { name: imageCaption });
    await expect(postImg).toBeVisible();
    await expect
      .poll(() => postImg.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0))
      .toBe(true);

    await familyPage.getByRole('button', { name: 'Curtir publicação (0 curtidas)' }).click();
    await expect(
      familyPage.getByRole('button', { name: 'Descurtir publicação (1 curtida)' }),
    ).toBeVisible();

    await familyPage.getByLabel('Novo comentário', { exact: true }).fill(commentBody);
    await familyPage.getByRole('button', { name: 'Comentar', exact: true }).click();
    await expect(familyPage.getByText(commentBody)).toBeVisible();
    await familyPage.context().close();

    // Outsider family sees no badge, no post in the list, no highlight, and 404 on direct link.
    const outsiderPage = await signedIn(
      browser,
      otherGuardianSession,
      `/minha-area/${otherAthleteId}`,
    );
    await expect(outsiderPage.getByRole('link', { name: 'Mural', exact: true })).toBeVisible();
    await outsiderPage.getByRole('link', { name: 'Mural', exact: true }).click();
    await expect(outsiderPage).toHaveURL(/\/mural$/);
    await expect(
      outsiderPage
        .getByText('Nenhum aviso por enquanto.')
        .or(outsiderPage.getByText('Você já viu tudo')),
    ).toBeVisible();
    await expect(outsiderPage.getByRole('listitem', { name: postTitle })).toHaveCount(0);
    await expect(
      outsiderPage
        .getByRole('region', { name: 'Avisos em destaque' })
        .getByRole('link', { name: new RegExp(postTitle) }),
    ).toHaveCount(0);

    const outsiderApi = await apiAs(address, saved(otherGuardianSession));
    const outsiderHighlights = await expectJson<{ items: { id: string }[] }>(
      await outsiderApi.get('/api/posts/highlights'),
      200,
    );
    expect(outsiderHighlights.items.some((item) => item.id === postId)).toBe(false);
    await outsiderApi.dispose();

    await outsiderPage.goto(`${panel}/mural/${postId}`);
    await expect(outsiderPage.getByText('Publicação não encontrada.')).toBeVisible();
    await outsiderPage.context().close();
  });

  test('a coach cannot choose Todos and has no pin or Publicar no site control', async ({
    browser,
  }) => {
    const page = await signedIn(browser, coachSession, '/');
    await openFromNav(page, 'Mural');
    await page.getByRole('link', { name: 'Novo post' }).click();
    await expect(page.getByRole('heading', { name: 'Nova publicação', level: 1 })).toBeVisible();

    await expect(page.getByRole('checkbox', { name: groupName, exact: true })).toBeVisible();
    await expect(page.getByRole('checkbox', { name: 'Todos', exact: true })).toHaveCount(0);
    await expect(page.getByRole('checkbox', { name: 'Fixar no topo', exact: true })).toHaveCount(0);
    await expect(page.getByRole('switch', { name: 'Publicar no site', exact: true })).toHaveCount(
      0,
    );
    await page.context().close();

    // API also refuses a coach trying to publish publicly, even to their own group.
    const coachApi = await apiAs(address, saved(coachSession));
    const denied = await expectJson<{ error: { code: string } }>(
      await coachApi.post('/api/posts', {
        data: {
          type: 'notice',
          title: `Tentativa pública ${run}`,
          body: 'Texto qualquer.',
          targets: [{ kind: 'group', groupId }],
          isPublic: true,
        },
      }),
      403,
    );
    expect(denied.error.code).toBe('public_not_allowed');
    await coachApi.dispose();
  });

  test('management creates a poll; two users vote; family sees counts only after voting; management closes it and voting afterwards is refused', async ({
    browser,
  }) => {
    const pollTitle = `Horário do amistoso ${run}`;
    const optionA = 'Sábado às 08h';
    const optionB = 'Domingo às 09h';

    const adminPage = await signedIn(browser, adminStatePath, '/mural/novo');
    await expect(
      adminPage.getByRole('heading', { name: 'Nova publicação', level: 1 }),
    ).toBeVisible();

    await choose(adminPage.getByLabel('Tipo', { exact: true }), { label: 'Enquete' });
    await adminPage.getByLabel('Título', { exact: true }).fill(pollTitle);
    await adminPage.getByLabel('Opção 1', { exact: true }).fill(optionA);
    await adminPage.getByLabel('Opção 2', { exact: true }).fill(optionB);
    await adminPage.getByRole('checkbox', { name: groupName, exact: true }).check();
    await adminPage.getByRole('button', { name: 'Publicar', exact: true }).click();

    await expect(adminPage).toHaveURL(/\/mural$/);
    await adminPage.getByRole('link', { name: pollTitle }).click();
    await expect(adminPage).toHaveURL(/\/mural\/[0-9a-f-]{36}$/);
    const pollId = new URL(adminPage.url()).pathname.split('/').at(-1) ?? '';
    await adminPage.context().close();

    // First voter: coach votes for option A.
    const coachPage = await signedIn(browser, coachSession, `/mural/${pollId}`);
    await coachPage.getByRole('radio', { name: optionA }).check();
    await coachPage.getByRole('button', { name: 'Votar', exact: true }).click();
    await expect(coachPage.getByText('1 voto (100%)')).toBeVisible();
    await expect(coachPage.getByText('1 participante')).toBeVisible();
    await coachPage.context().close();

    // Second voter: family sees NO counts before voting, then sees counts (without voter names)
    // after voting for option B.
    const familyPage = await signedIn(browser, guardianSession, `/mural/${pollId}`);
    await expect(familyPage.getByRole('radio', { name: optionA })).toBeVisible();
    await expect(familyPage.getByRole('progressbar')).toHaveCount(0);
    await expect(familyPage.getByText(/voto/)).toHaveCount(0);

    await familyPage.getByRole('radio', { name: optionB }).check();
    await familyPage.getByRole('button', { name: 'Votar', exact: true }).click();
    await expect(familyPage.getByText('2 participantes')).toBeVisible();
    await expect(familyPage.getByText('1 voto (50%)')).toHaveCount(2);
    await expect(familyPage.getByText(/Votaram:/)).toHaveCount(0);

    // Management sees voter names and closes the poll.
    const closePage = await signedIn(browser, adminStatePath, `/mural/${pollId}`);
    await expect(closePage.getByText(`Votaram: ${coachName}`)).toBeVisible();
    await expect(closePage.getByText(`Votaram: ${guardianName}`)).toBeVisible();
    await closePage.getByRole('button', { name: 'Encerrar enquete', exact: true }).click();
    const dialog = closePage.getByRole('alertdialog');
    await dialog.getByRole('button', { name: 'Encerrar enquete', exact: true }).click();
    await expect(closePage.getByText(/Enquete encerrada/)).toBeVisible();
    await closePage.context().close();

    // Family tries to change their vote after the poll was closed: refused in UI and API.
    await familyPage.getByRole('radio', { name: optionA }).check();
    await familyPage.getByRole('button', { name: 'Alterar voto', exact: true }).click();
    await expect(familyPage.getByText(/encerrada/i).first()).toBeVisible();
    await expect(familyPage.getByRole('button', { name: 'Alterar voto' })).toHaveCount(0);
    await expect(familyPage.getByRole('radio')).toHaveCount(0);
    await familyPage.context().close();

    const familyApi = await apiAs(address, saved(guardianSession));
    const postDetail = await expectJson<{ poll: { options: { id: string }[] } }>(
      await familyApi.get(`/api/posts/${pollId}`),
      200,
    );
    const firstOptionId = postDetail.poll.options[0]?.id ?? '';
    const closedVote = await familyApi.put(`/api/posts/${pollId}/vote`, {
      data: { optionIds: [firstOptionId] },
    });
    expect(closedVote.status()).toBe(409);
    await familyApi.dispose();
  });

  test('management marks a post Publicar no site and sees the Público badge', async ({
    browser,
  }) => {
    const publicTitle = `Festival de atletismo ${run}`;
    let publicPostId = '';

    try {
      const page = await signedIn(browser, adminStatePath, '/mural/novo');
      await expect(page.getByRole('heading', { name: 'Nova publicação', level: 1 })).toBeVisible();

      await page.getByLabel('Título', { exact: true }).fill(publicTitle);
      await page.getByLabel('Texto', { exact: true }).fill('Evento aberto à comunidade.');
      await page.getByRole('checkbox', { name: 'Todos', exact: true }).check();

      const publicSwitch = page.getByRole('switch', { name: 'Publicar no site', exact: true });
      await expect(publicSwitch).toBeEnabled();
      await page.getByText('Publicar no site', { exact: true }).click();
      await expect(publicSwitch).toBeChecked();
      await expect(
        page.getByText('Este post ficará visível para qualquer pessoa na internet'),
      ).toBeVisible();

      await page.getByRole('button', { name: 'Publicar', exact: true }).click();
      await expect(page).toHaveURL(/\/mural$/);
      await page.getByRole('link', { name: publicTitle }).click();
      await expect(page).toHaveURL(/\/mural\/[0-9a-f-]{36}$/);
      publicPostId = new URL(page.url()).pathname.split('/').at(-1) ?? '';

      await expect(page.getByText('Público', { exact: true })).toBeVisible();
      await page.context().close();
    } finally {
      // Remove the "Todos" post so it never pollutes other specs or repeat runs.
      if (publicPostId) {
        const admin = await adminApi(address);
        await admin.delete(`/api/posts/${publicPostId}`);
        await admin.dispose();
      }
    }
  });
});
