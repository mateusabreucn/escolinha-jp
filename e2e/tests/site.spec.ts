import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test, type APIRequestContext, type Browser, type Page } from '@playwright/test';
import { adminStatePath, panel } from '../support/accounts.js';
import { choose, expectNoNavLink, openFromNav } from '../support/panel.js';
import {
  adminApi,
  apiAs,
  clientAddress,
  expectJson,
  invitedCoach,
  type Session,
} from '../support/setup.js';
import {
  extractPublicMediaPath,
  hasJpegExif,
  site,
  siteRevalidateSecret,
  withSiteLock,
} from '../support/site.js';

const coachPassword = 'Treino-Treino-1';
const exifPhotoPath = fileURLToPath(new URL('../fixtures/foto-exif.jpg', import.meta.url));
const run = randomUUID().slice(0, 8);
const address = clientAddress();

interface SiteSettingsPayload {
  activeCircuitYear: number;
  aboutText: string | null;
  showRaces: boolean;
  showAbout: boolean;
  showPartners: boolean;
  showNews: boolean;
  showEvents: boolean;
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

async function signedIn(browser: Browser, session: Session | null, path = '/') {
  const context = await browser.newContext({
    extraHTTPHeaders: address,
    storageState: saved(session),
  });
  const page = await context.newPage();
  await page.goto(`${panel}${path}`);
  return page;
}

/**
 * Checks whether a header anchor (e.g. `#quem-somos`) is present on the public home page,
 * opening the mobile navigation drawer when the viewport uses the collapsed menu.
 */
async function hasHeaderAnchor(page: Page, href: string): Promise<boolean> {
  const header = page.getByRole('banner');
  const openMenu = header.getByRole('button', { name: 'Abrir menu' });
  if (await openMenu.isVisible()) {
    await openMenu.click();
    const present = (await header.locator(`#menu-movel a[href="${href}"]`).count()) > 0;
    await header.getByRole('button', { name: 'Fechar menu' }).click();
    return present;
  }
  return (await header.locator(`nav a[href="${href}"]`).count()) > 0;
}

test.describe.configure({ mode: 'serial' });
test.describe('site: panel edits reach the public site, privacy and permissions', () => {
  const coachName = `Treinador Site ${run}`;
  const groupName = `Grupo Site ${run}`;
  let coachSession: Session | null = null;
  let groupId = '';

  test.beforeAll(async () => {
    const coach = await invitedCoach(address, {
      fullName: coachName,
      email: `treinador-site-${run}@example.org`,
      password: coachPassword,
    });
    const group = await expectJson<{ id: string }>(
      await coach.post('/api/groups', { data: { name: groupName } }),
      201,
    );
    groupId = group.id;
    coachSession = await stateOf(coach);
  });

  test('management edits a race and the active circuit year in the panel and the public home shows the change', async ({
    browser,
    page,
  }) => {
    await withSiteLock(async () => {
      const admin = await adminApi(address);
      const original = await expectJson<SiteSettingsPayload>(
        await admin.get('/api/site/settings'),
        200,
      );
      const racesList = await expectJson<{ years: number[] }>(
        await admin.get('/api/site/races'),
        200,
      );
      const targetYear = Math.max(...racesList.years, original.activeCircuitYear, 2030) + 1;
      const initialTitle = `Etapa Inicial ${run}`;
      const updatedTitle = `Etapa Atualizada ${run}`;
      const updatedUrl = `https://example.org/inscricao-${run}`;
      let raceId = '';

      try {
        if (!original.showRaces) {
          await expectJson(
            await admin.patch('/api/site/settings', { data: { showRaces: true } }),
            200,
          );
        }

        // Upload a valid banner (> 100 px) and create the race in the future test year so the
        // existing circuit year is untouched.
        const uploaded = await expectJson<{ fileId: string }>(
          await admin.post('/api/site/images', {
            multipart: {
              purpose: 'race',
              file: {
                name: 'foto-exif.jpg',
                mimeType: 'image/jpeg',
                buffer: readFileSync(exifPhotoPath),
              },
            },
          }),
          201,
        );

        const created = await expectJson<{ id: string }>(
          await admin.post('/api/site/races', {
            data: {
              circuitYear: targetYear,
              title: initialTitle,
              raceDate: `${targetYear}-06-15`,
              city: 'Rio Verde',
              place: 'Parque Municipal',
              imageFileId: uploaded.fileId,
              registrationUrl: 'https://example.org/inicial',
            },
          }),
          201,
        );
        raceId = created.id;

        // Prime the public site's Next.js cache before editing in the panel.
        await page.goto(`${site}/`);
        await expect(page.getByRole('heading', { level: 1 })).toBeVisible();

        // Management switches the active circuit year and edits the race's title and link.
        const adminPage = await signedIn(browser, adminStatePath, '/');
        await openFromNav(adminPage, 'Site');
        await expect(adminPage.getByRole('heading', { name: 'Site', level: 1 })).toBeVisible();

        await choose(adminPage.getByLabel('Ano do circuito'), { value: String(targetYear) });
        await adminPage.getByRole('button', { name: 'Usar este ano no site' }).click();
        await expect(adminPage.getByText('Este é o ano mostrado no site.')).toBeVisible();

        await adminPage.getByRole('button', { name: `Editar ${initialTitle}` }).click();
        const dialog = adminPage.getByRole('dialog', { name: 'Editar corrida' });
        await expect(dialog).toBeVisible();
        await dialog.getByLabel('Título', { exact: true }).fill(updatedTitle);
        await dialog.getByLabel('Link de inscrição (opcional)', { exact: true }).fill(updatedUrl);
        await dialog.getByRole('button', { name: 'Salvar', exact: true }).click();
        await expect(dialog).toHaveCount(0);
        await expect(
          adminPage.getByRole('heading', { name: updatedTitle, level: 3 }),
        ).toBeVisible();
        await adminPage.context().close();

        // After the API's revalidation call, the public home renders the new year, title and link.
        await expect
          .poll(
            async () => {
              await page.goto(`${site}/`, { waitUntil: 'domcontentloaded' });
              return page.getByRole('heading', { name: updatedTitle, level: 3 }).isVisible();
            },
            { timeout: 10_000 },
          )
          .toBe(true);

        await expect(
          page.getByRole('heading', {
            name: `Circuito de Corridas de Rua ${targetYear}`,
            level: 2,
          }),
        ).toBeVisible();

        const raceCard = page.locator('article', { hasText: updatedTitle });
        await expect(raceCard.getByRole('link', { name: 'Inscreva-se' })).toHaveAttribute(
          'href',
          updatedUrl,
        );
      } finally {
        await admin.patch('/api/site/settings', {
          data: {
            activeCircuitYear: original.activeCircuitYear,
            showRaces: original.showRaces,
          },
        });
        if (raceId) {
          await admin.delete(`/api/site/races/${raceId}`);
        }
        await admin.dispose();
      }
    });
  });

  test('management hides a section in Seções and the home no longer shows it or its header anchor', async ({
    browser,
    page,
  }) => {
    await withSiteLock(async () => {
      const admin = await adminApi(address);
      const original = await expectJson<SiteSettingsPayload>(
        await admin.get('/api/site/settings'),
        200,
      );

      try {
        // Guarantee "Quem somos" has content and is visible on a fresh database.
        const ensuredAboutText =
          original.aboutText && original.aboutText.trim().length > 0
            ? original.aboutText
            : `Projeto social de atletismo em Rio Verde (${run}).`;
        await expectJson(
          await admin.patch('/api/site/settings', {
            data: { showAbout: true, aboutText: ensuredAboutText },
          }),
          200,
        );

        await expect
          .poll(
            async () => {
              await page.goto(`${site}/`, { waitUntil: 'domcontentloaded' });
              return page.getByRole('heading', { name: 'Quem somos', level: 2 }).isVisible();
            },
            { timeout: 10_000 },
          )
          .toBe(true);
        expect(await hasHeaderAnchor(page, '#quem-somos')).toBe(true);

        // Management hides "Quem somos" in the Seções tab.
        const adminPage = await signedIn(browser, adminStatePath, '/site');
        await adminPage.getByRole('tab', { name: 'Seções', exact: true }).click();
        const aboutSwitch = adminPage.getByRole('switch', { name: 'Quem somos' });
        await expect(aboutSwitch).toBeChecked();
        await adminPage.getByText('Quem somos', { exact: true }).click();
        await expect(aboutSwitch).not.toBeChecked();
        await adminPage.getByRole('button', { name: 'Salvar', exact: true }).click();
        await expect(adminPage.getByText('Salvo.')).toBeVisible();
        await adminPage.context().close();

        // Home no longer shows the section or its header anchor.
        await expect
          .poll(
            async () => {
              await page.goto(`${site}/`, { waitUntil: 'domcontentloaded' });
              return page.getByRole('heading', { name: 'Quem somos', level: 2 }).count();
            },
            { timeout: 10_000 },
          )
          .toBe(0);
        await expect(page.locator('#quem-somos')).toHaveCount(0);
        expect(await hasHeaderAnchor(page, '#quem-somos')).toBe(false);
      } finally {
        await admin.patch('/api/site/settings', {
          data: {
            showAbout: original.showAbout,
            aboutText: original.aboutText,
          },
        });
        await admin.dispose();
      }
    });
  });

  test('public post appears on home, /novidades/[id] and sitemap with EXIF-free image; private, group and deleted posts never appear; making it private removes it', async ({
    browser,
    page,
    request,
  }) => {
    // Prove the fixture itself contains EXIF/GPS metadata before uploading.
    const fixtureBytes = readFileSync(exifPhotoPath);
    expect(hasJpegExif(fixtureBytes)).toBe(true);
    expect(fixtureBytes.includes('LeakyCamera')).toBe(true);
    expect(fixtureBytes.includes('Segredo de familia')).toBe(true);

    await withSiteLock(async () => {
      const admin = await adminApi(address);
      const original = await expectJson<SiteSettingsPayload>(
        await admin.get('/api/site/settings'),
        200,
      );

      const publicTitle = `Notícia Pública ${run}`;
      const publicBody = `Texto aberto da publicação ${run}.`;
      const publicCaption = `Foto pública sem EXIF ${run}`;
      const privateTitle = `Aviso Privado ${run}`;
      const groupTitle = `Aviso do Grupo ${run}`;
      const deletedTitle = `Notícia Apagada ${run}`;

      let publicPostId = '';
      let privatePostId = '';
      let groupPostId = '';

      try {
        if (!original.showNews) {
          await expectJson(
            await admin.patch('/api/site/settings', { data: { showNews: true } }),
            200,
          );
        }

        // Create a private "everyone" post, a group-targeted post, and a deleted public post.
        const privatePost = await expectJson<{ id: string }>(
          await admin.post('/api/posts', {
            data: {
              type: 'notice',
              title: privateTitle,
              body: 'Somente interno.',
              targets: [{ kind: 'everyone' }],
              isPublic: false,
            },
          }),
          201,
        );
        privatePostId = privatePost.id;

        const groupPost = await expectJson<{ id: string }>(
          await admin.post('/api/posts', {
            data: {
              type: 'notice',
              title: groupTitle,
              body: 'Somente para o grupo.',
              targets: [{ kind: 'group', groupId }],
              isPublic: false,
            },
          }),
          201,
        );
        groupPostId = groupPost.id;

        const deletedPost = await expectJson<{ id: string }>(
          await admin.post('/api/posts', {
            data: {
              type: 'notice',
              title: deletedTitle,
              body: 'Publicada e apagada em seguida.',
              targets: [{ kind: 'everyone' }],
              isPublic: true,
            },
          }),
          201,
        );
        const deletedPostId = deletedPost.id;
        expect((await admin.delete(`/api/posts/${deletedPostId}`)).status()).toBe(204);

        // Prime the public site cache before creating the public post.
        await page.goto(`${site}/`);
        await expect(page.getByRole('heading', { level: 1 })).toBeVisible();

        // Management publishes a public post with the EXIF JPEG fixture in the panel.
        const adminPage = await signedIn(browser, adminStatePath, '/mural/novo');
        await expect(
          adminPage.getByRole('heading', { name: 'Nova publicação', level: 1 }),
        ).toBeVisible();
        await adminPage.getByLabel('Título', { exact: true }).fill(publicTitle);
        await adminPage.getByLabel('Texto', { exact: true }).fill(publicBody);
        await adminPage.getByLabel(/Adicionar imagem/i).setInputFiles(exifPhotoPath);
        await adminPage.getByLabel('Legenda da imagem 1').fill(publicCaption);
        await adminPage.getByRole('checkbox', { name: 'Todos', exact: true }).check();

        const publicSwitch = adminPage.getByRole('switch', { name: 'Publicar no site' });
        await expect(publicSwitch).toBeEnabled();
        await adminPage.getByText('Publicar no site', { exact: true }).click();
        await expect(publicSwitch).toBeChecked();

        await adminPage.getByRole('button', { name: 'Publicar', exact: true }).click();
        await expect(adminPage).toHaveURL(/\/mural$/);
        await adminPage.getByRole('link', { name: publicTitle }).click();
        await expect(adminPage).toHaveURL(/\/mural\/[0-9a-f-]{36}$/);
        publicPostId = new URL(adminPage.url()).pathname.split('/').at(-1) ?? '';
        await adminPage.context().close();

        // Home shows the public post and never the private, group or deleted posts.
        await expect
          .poll(
            async () => {
              await page.goto(`${site}/`, { waitUntil: 'domcontentloaded' });
              return page.getByRole('link', { name: publicTitle }).isVisible();
            },
            { timeout: 10_000 },
          )
          .toBe(true);
        await expect(page.getByText(privateTitle)).toHaveCount(0);
        await expect(page.getByText(groupTitle)).toHaveCount(0);
        await expect(page.getByText(deletedTitle)).toHaveCount(0);

        // /novidades/[id] shows the post and its image served from /api/public/media/:id with no EXIF.
        await page.getByRole('link', { name: publicTitle }).click();
        await expect(page).toHaveURL(`${site}/novidades/${publicPostId}`);
        await expect(page.getByRole('heading', { name: publicTitle, level: 1 })).toBeVisible();
        await expect(page.getByText(publicBody)).toBeVisible();
        await expect(page.getByText(publicCaption)).toBeVisible();

        const postImage = page.locator('figure img').first();
        await expect(postImage).toBeVisible();
        await expect
          .poll(async () => postImage.evaluate((img: HTMLImageElement) => img.naturalWidth))
          .toBeGreaterThan(0);

        const imgSrc = await postImage.getAttribute('src');
        expect(imgSrc).toBeTruthy();
        const mediaPath = extractPublicMediaPath(imgSrc!);

        const mediaResponse = await request.get(`${site}${mediaPath}`);
        expect(mediaResponse.status()).toBe(200);
        expect(mediaResponse.headers()['content-type']).toMatch(/^image\/jpeg\b/);
        const servedBytes = await mediaResponse.body();
        expect(hasJpegExif(servedBytes)).toBe(false);
        expect(servedBytes.includes('Exif')).toBe(false);
        expect(servedBytes.includes('LeakyCamera')).toBe(false);
        expect(servedBytes.includes('Segredo')).toBe(false);

        // /novidades listing and direct detail URLs exclude private, group and deleted posts.
        await page.goto(`${site}/novidades`);
        await expect(page.getByRole('link', { name: publicTitle })).toBeVisible();
        await expect(page.getByText(privateTitle)).toHaveCount(0);
        await expect(page.getByText(groupTitle)).toHaveCount(0);
        await expect(page.getByText(deletedTitle)).toHaveCount(0);

        for (const hiddenId of [privatePostId, groupPostId, deletedPostId]) {
          const hiddenRes = await request.get(`${site}/novidades/${hiddenId}`);
          expect(hiddenRes.status()).toBe(404);
        }

        // Sitemap contains the public post and none of the private/group/deleted ones.
        const sitemapBefore = await request.get(`${site}/sitemap.xml`);
        expect(sitemapBefore.status()).toBe(200);
        const sitemapXmlBefore = await sitemapBefore.text();
        expect(sitemapXmlBefore).toContain(`/novidades/${publicPostId}`);
        expect(sitemapXmlBefore).not.toContain(`/novidades/${privatePostId}`);
        expect(sitemapXmlBefore).not.toContain(`/novidades/${groupPostId}`);
        expect(sitemapXmlBefore).not.toContain(`/novidades/${deletedPostId}`);

        // Management makes the public post private in the panel.
        const editPage = await signedIn(browser, adminStatePath, `/mural/${publicPostId}/editar`);
        const editPublicSwitch = editPage.getByRole('switch', { name: 'Publicar no site' });
        await expect(editPublicSwitch).toBeChecked();
        await editPage.getByText('Publicar no site', { exact: true }).click();
        await expect(editPublicSwitch).not.toBeChecked();
        await editPage.getByRole('button', { name: 'Salvar alterações', exact: true }).click();
        await expect(editPage).toHaveURL(/\/mural$/);
        await editPage.context().close();

        // The post disappears from the home, returns 404 on /novidades/[id], and leaves the sitemap.
        await expect
          .poll(
            async () => {
              await page.goto(`${site}/`, { waitUntil: 'domcontentloaded' });
              return page.getByRole('link', { name: publicTitle }).count();
            },
            { timeout: 10_000 },
          )
          .toBe(0);

        const removedDetail = await request.get(`${site}/novidades/${publicPostId}`);
        expect(removedDetail.status()).toBe(404);

        const sitemapAfter = await request.get(`${site}/sitemap.xml`);
        expect(sitemapAfter.status()).toBe(200);
        expect(await sitemapAfter.text()).not.toContain(`/novidades/${publicPostId}`);
      } finally {
        for (const id of [publicPostId, privatePostId, groupPostId]) {
          if (id) await admin.delete(`/api/posts/${id}`);
        }
        if (!original.showNews) {
          await admin.patch('/api/site/settings', { data: { showNews: original.showNews } });
        }
        await admin.dispose();
      }
    });
  });

  test('coach has no Site nav entry, /site shows forbidden view, and /site/* API returns 403', async ({
    browser,
  }) => {
    const coachPage = await signedIn(browser, coachSession, '/');
    await expectNoNavLink(coachPage, 'Site');

    await coachPage.goto(`${panel}/site`);
    await expect(coachPage.getByText('Você não tem permissão para ver esta página.')).toBeVisible();
    await expect(coachPage.getByRole('tab', { name: 'Corridas' })).toHaveCount(0);
    await coachPage.context().close();

    const coachApi = await apiAs(address, saved(coachSession));
    expect((await coachApi.get('/api/site/settings')).status()).toBe(403);
    expect(
      (await coachApi.patch('/api/site/settings', { data: { showRaces: false } })).status(),
    ).toBe(403);
    expect((await coachApi.get('/api/site/races')).status()).toBe(403);
    await coachApi.dispose();
  });

  test('refresh endpoint refuses missing or wrong secret and accepts the configured secret', async ({
    request,
  }) => {
    const missing = await request.post(`${site}/api/revalidate`);
    expect(missing.status()).toBe(401);

    const wrong = await request.post(`${site}/api/revalidate`, {
      headers: { 'x-revalidate-secret': 'wrong-secret' },
    });
    expect(wrong.status()).toBe(401);

    const valid = await request.post(`${site}/api/revalidate`, {
      headers: { 'x-revalidate-secret': siteRevalidateSecret },
    });
    expect(valid.status()).toBe(200);
    expect(await valid.json()).toEqual({ revalidated: true });
  });
});
