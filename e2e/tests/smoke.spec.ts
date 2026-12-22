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
    await expect(page.getByLabel('Senha', { exact: true })).toBeEnabled();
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
  test('home renders the brand, main heading, and where-we-are section without overflow', async ({
    page,
  }) => {
    await page.goto(`${site}/`);
    const header = page.getByRole('banner');
    await expect(header.getByRole('link', { name: 'Escolinha JP' })).toBeVisible();
    await expect(header.locator('img[src="/brand/shield.svg"]')).toBeVisible();
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.getByRole('heading', { level: 2, name: 'Onde estamos' })).toBeVisible();
    await expect(page.getByRole('contentinfo')).toBeVisible();

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
  });
});

// Barlow and Barlow Condensed are self-hosted. The panel keeps the family names; next/font renames
// them (`__Barlow_Condensed_1a2b3c`), so the patterns accept both spellings.
const displayFamily = /^"?(__)?Barlow[ _]Condensed/;
const sansFamily = /^"?(__)?Barlow(?![ _]Condensed)/;
const googleFonts = /^https?:\/\/fonts\.(googleapis|gstatic)\.com\//;

const typographyPages = [
  { name: 'panel', url: `${panel}/entrar` },
  { name: 'site', url: `${site}/` },
];

for (const { name, url } of typographyPages) {
  test.describe(`${name} typography`, () => {
    test('headings use Barlow Condensed and the body uses Barlow, all self-hosted', async ({
      page,
    }) => {
      const googleRequests: string[] = [];
      page.on('request', (request) => {
        if (googleFonts.test(request.url())) googleRequests.push(request.url());
      });

      await page.goto(url, { waitUntil: 'networkidle' });
      const families = await page.evaluate(async () => {
        await document.fonts.ready;
        const computed = (selector: string) =>
          getComputedStyle(document.querySelector(selector) as Element).fontFamily;
        return {
          h1: computed('h1'),
          body: computed('body'),
          loaded: [...document.fonts]
            .filter((face) => face.status === 'loaded')
            .map((face) => face.family),
        };
      });

      expect(families.h1).toMatch(displayFamily);
      expect(families.body).toMatch(sansFamily);
      // The font files were really downloaded, not just named in the CSS.
      expect(families.loaded.some((family) => displayFamily.test(family))).toBe(true);
      expect(families.loaded.some((family) => sansFamily.test(family))).toBe(true);
      expect(googleRequests).toEqual([]);
    });
  });
}
