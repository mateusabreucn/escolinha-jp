import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { adminApi, clientAddress, expectJson } from '../support/setup.js';
import { site, withSiteLock } from '../support/site.js';

/**
 * The home page in a real browser: what fits on the first screen, what works without JavaScript or
 * with the keyboard, motion, weight and layout shift. States and content rules are unit tests in
 * `apps/site`.
 */

const photo = readFileSync(
  fileURLToPath(new URL('../../apps/api/seed-assets/demo/hero.jpg', import.meta.url)),
);
const address = clientAddress();

const longHeadline =
  'Educando, formando e valorizando crianças, jovens e adultos no atletismo goiano';
const longTitle =
  'Corrida Especial de Aniversário da Cidade de Rio Verde e do Sudoeste Goiano, com percurso infantil e caminhada familiar';
const opening = 'A Escolinha forma atletas em Rio Verde. '.repeat(6).trim();
const ending = 'Nosso objetivo é ajudar mais jovens e adultos pelo esporte. '.repeat(6).trim();

interface Settings {
  activeCircuitYear: number;
  heroHeadline: string | null;
  heroImageFileId: string | null;
  aboutText: string | null;
  showRaces: boolean;
  showAbout: boolean;
}

/** Fills the home page with one race of a future year, runs `check`, then restores the settings. */
async function withHome(
  content: { headline: string; raceTitle: string },
  check: () => Promise<void>,
): Promise<void> {
  await withSiteLock(async () => {
    const admin = await adminApi(address);
    const original = await expectJson<Settings>(await admin.get('/api/site/settings'), 200);
    const { years } = await expectJson<{ years: number[] }>(
      await admin.get('/api/site/races'),
      200,
    );
    const year = Math.max(...years, original.activeCircuitYear, 2030) + 1;
    let raceId = '';
    try {
      const race = await expectJson<{ id: string }>(
        await admin.post('/api/site/races', {
          data: {
            circuitYear: year,
            title: content.raceTitle,
            // The longest month name: the date is large type too.
            raceDate: `${year}-09-28`,
            city: 'Rio Verde',
            place: 'Parque Municipal',
            note: 'Lote 1 até o fim do mês',
            imageFileId: await uploadPhoto(admin, 'race'),
            registrationUrl: 'https://example.org/inscricao',
          },
        }),
        201,
      );
      raceId = race.id;
      await expectJson(
        await admin.patch('/api/site/settings', {
          data: {
            activeCircuitYear: year,
            heroHeadline: content.headline,
            heroImageFileId: await uploadPhoto(admin, 'hero'),
            aboutText: `${opening}\n\n${ending}`,
            showRaces: true,
            showAbout: true,
          },
        }),
        200,
      );
      await check();
    } finally {
      await admin.patch('/api/site/settings', {
        data: {
          activeCircuitYear: original.activeCircuitYear,
          heroHeadline: original.heroHeadline,
          heroImageFileId: original.heroImageFileId,
          aboutText: original.aboutText,
          showRaces: original.showRaces,
          showAbout: original.showAbout,
        },
      });
      if (raceId) await admin.delete(`/api/site/races/${raceId}`);
      await admin.dispose();
    }
  });
}

async function uploadPhoto(admin: APIRequestContext, purpose: 'hero' | 'race'): Promise<string> {
  const { fileId } = await expectJson<{ fileId: string }>(
    await admin.post('/api/site/images', {
      multipart: { purpose, file: { name: 'foto.jpg', mimeType: 'image/jpeg', buffer: photo } },
    }),
    201,
  );
  return fileId;
}

/** Opens the home page once the edit has reached it, on the smallest screen of the acceptance criteria. */
async function openHome(page: Page, raceTitle: string): Promise<void> {
  const { width } = page.viewportSize()!;
  await page.setViewportSize({ width, height: width < 1024 ? 740 : 800 });
  // Google's map is not ours to measure, and the tests must not depend on it.
  await page.route('**/maps.google.com/**', (route) => route.abort());
  await expect
    .poll(async () => {
      await page.goto(`${site}/`);
      return page.getByRole('heading', { name: raceTitle, level: 3 }).count();
    })
    .toBe(1);
}

const cases = [
  {
    name: 'short race title',
    headline: 'Educando e valorizando o atletismo',
    raceTitle: '1ª Etapa',
  },
  { name: 'longest race title and headline', headline: longHeadline, raceTitle: longTitle },
];

for (const { name, headline, raceTitle } of cases) {
  test(`the next race, its date and Inscreva-se fit on the first screen, beside the photo: ${name}`, async ({
    page,
  }) => {
    await withHome({ headline, raceTitle }, async () => {
      await openHome(page, raceTitle);
      const hero = page.locator('#inicio');
      const date = hero.getByText('28 de setembro');
      const link = hero.getByRole('link', { name: 'Inscreva-se' });

      await expect(hero.getByText(raceTitle, { exact: true })).toBeInViewport({ ratio: 1 });
      await expect(date).toBeInViewport({ ratio: 1 });
      await expect(link).toBeInViewport({ ratio: 1 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
        page.viewportSize()!.width,
      );

      // No text sits on the photo's frame (the photo itself moves a little inside it on load), so it is readable over any photo the hub receives.
      const photoBox = (await hero.getByRole('img').locator('..').boundingBox())!;
      const textBox = (await hero.getByRole('heading', { level: 1 }).locator('..').boundingBox())!;
      const apart =
        photoBox.y + photoBox.height <= textBox.y + 1 ||
        textBox.x + textBox.width <= photoBox.x + 25;
      expect(apart, JSON.stringify({ photoBox, textBox })).toBe(true);
    });
  });
}

test('the home page shows all its content with JavaScript off', async ({ browser }, testInfo) => {
  await withHome(
    { headline: 'Educando e valorizando o atletismo', raceTitle: '1ª Etapa' },
    async () => {
      const context = await browser.newContext({
        viewport: testInfo.project.use.viewport ?? null,
        javaScriptEnabled: false,
      });
      const page = await context.newPage();
      await openHome(page, '1ª Etapa');

      const hidden = await page.evaluate(() =>
        [...document.querySelectorAll('main *')]
          .filter((element) => getComputedStyle(element).opacity !== '1')
          .map((element) => element.className),
      );
      expect(hidden).toEqual([]);
      await expect(page.getByText(opening)).toBeVisible();
      await page.getByText('Ler a história completa').click();
      await expect(page.getByText(ending)).toBeVisible();
      await context.close();
    },
  );
});

test('the full Quem somos text opens by keyboard without moving the title', async ({ page }) => {
  await withHome(
    { headline: 'Educando e valorizando o atletismo', raceTitle: '1ª Etapa' },
    async () => {
      await openHome(page, '1ª Etapa');
      const story = page.locator('#quem-somos details');
      const title = page.getByRole('heading', { name: 'Quem somos' });
      // From the top of the document: focus makes the page scroll smoothly, which is not a shift.
      const titleTop = () =>
        title.evaluate((element) => element.getBoundingClientRect().top + window.scrollY);
      await expect(page.getByText(ending)).toBeHidden();

      const summary = story.locator('summary');
      await summary.focus();
      const before = await titleTop();
      await page.keyboard.press('Enter');
      await expect(page.getByText(ending)).toBeVisible();
      await expect(summary).toHaveText('Mostrar menos', { useInnerText: true });
      await expect(summary).toBeFocused();
      expect(await titleTop()).toBeCloseTo(before, 0);
    },
  );
});

test('motion runs once and is off with prefers-reduced-motion', async ({ page }) => {
  await withHome(
    { headline: 'Educando e valorizando o atletismo', raceTitle: '1ª Etapa' },
    async () => {
      const iterations = () =>
        page.evaluate(() => {
          const photo = document.querySelector('#inicio img')!;
          const { animationName, animationIterationCount } = getComputedStyle(photo);
          return animationName === 'none' ? 0 : Number(animationIterationCount);
        });
      await page.emulateMedia({ reducedMotion: 'no-preference' });
      await openHome(page, '1ª Etapa');
      expect(await iterations()).toBe(1);
      await page.emulateMedia({ reducedMotion: 'reduce' });
      expect(await iterations()).toBe(0);
    },
  );
});

test('the home page stays under 400 KB of JavaScript and does not shift while it loads', async ({
  page,
}) => {
  await withHome({ headline: longHeadline, raceTitle: longTitle }, async () => {
    await page.addInitScript(() => {
      const shifts: number[] = [];
      Object.assign(window, { shifts });
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries())
          shifts.push((entry as unknown as { value: number }).value);
      }).observe({ type: 'layout-shift', buffered: true });
    });
    // A slow phone paints with the fallback fonts first: hold the real ones until it has.
    await page.route('**/*.woff2', async (route) => {
      await page.waitForFunction(
        () => performance.getEntriesByName('first-contentful-paint').length > 0,
      );
      await route.continue();
    });
    await openHome(page, longTitle);
    // Lazy images below the first screen load on the way down.
    for (const section of await page.locator('main section').all()) {
      await section.evaluate((node) => node.scrollIntoView({ behavior: 'instant' }));
      await expect
        .poll(() =>
          section.evaluate((node) =>
            [...node.querySelectorAll('img')].every((img) => img.complete),
          ),
        )
        .toBe(true);
    }

    const { shift, scriptBytes } = await page.evaluate(() => ({
      shift: (window as unknown as { shifts: number[] }).shifts.reduce(
        (sum, value) => sum + value,
        0,
      ),
      scriptBytes: performance
        .getEntriesByType('resource')
        .filter((entry) => entry.name.includes('.js'))
        .reduce((sum, entry) => sum + (entry as PerformanceResourceTiming).encodedBodySize, 0),
    }));
    expect(shift).toBeLessThan(0.01);
    expect(scriptBytes).toBeGreaterThan(0);
    expect(scriptBytes).toBeLessThan(400_000);
  });
});
