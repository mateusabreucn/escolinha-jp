import type {
  GetApiPublicSiteResponse,
  SitePartner,
  SiteRace,
  SiteSettings,
} from '@escolinha/api-client';
import { http, HttpResponse } from 'msw';
import { coachUser, errorBody } from '@/test/api-mocks';
import { server } from '@/test/msw-server';

export const managementUser = {
  ...coachUser,
  id: 'user-management',
  roles: ['management' as const],
};
export const guardianUser = {
  ...coachUser,
  id: 'user-guardian',
  roles: [] as [],
  derived: { athleteIds: [], guardianOfAthleteIds: ['a'] },
};

export const NOW = '2026-12-01T10:00:00.000Z';
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

export function makeRace(n: number, overrides: Partial<SiteRace> = {}): SiteRace {
  return {
    id: id(n),
    circuitYear: 2027,
    title: `${n}ª Etapa`,
    raceDate: `2027-0${n + 3}-05`,
    city: 'Rio Verde',
    place: null,
    imageFileId: id(n + 4),
    imageUrl: `/api/public/media/${id(n + 4)}`,
    registrationUrl: 'https://inscricoes.example.org/etapa',
    note: null,
    status: 'open',
    isSample: false,
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

export function makePartner(n: number, overrides: Partial<SitePartner> = {}): SitePartner {
  return {
    id: id(n),
    kind: 'sponsor',
    name: `Parceiro ${n}`,
    logoFileId: id(n + 4),
    logoUrl: `/api/public/media/${id(n + 4)}`,
    linkUrl: null,
    position: 0,
    active: true,
    isSample: false,
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

export type FoundationPublicInfo = GetApiPublicSiteResponse['foundation'];

export function makeSettings(overrides: Partial<SiteSettings> = {}): SiteSettings {
  return {
    activeCircuitYear: 2027,
    heroHeadline: 'Atletismo para transformar vidas',
    heroSubline: 'Formação esportiva e cidadania em Rio Verde-GO.',
    heroImageFileId: id(20),
    heroImageUrl: `/api/public/media/${id(20)}`,
    aboutText: 'Somos uma **fundação social** dedicada ao atletismo.',
    aboutImageFileId: id(21),
    aboutImageUrl: `/api/public/media/${id(21)}`,
    aboutNumbers: [
      { value: '17', label: 'anos de atuação' },
      { value: '200+', label: 'atletas atendidos' },
    ],
    instagramUrl: 'https://www.instagram.com/escolinhajp/',
    whatsapp: '5564992737883',
    openingHours: 'Seg a Sex, 14h às 18h',
    directionsNote: 'Entrada pelo portão principal da pista.',
    mapUrl: 'https://maps.google.com/?q=Rio+Verde+GO',
    showRaces: true,
    showAbout: true,
    showPartners: true,
    showNews: true,
    showEvents: true,
    sampleContent: false,
    updatedAt: NOW,
    ...overrides,
  };
}

export function makeFoundation(
  overrides: Partial<FoundationPublicInfo> = {},
): FoundationPublicInfo {
  return {
    name: 'Escolinha de Atletismo e Fundação Social JP',
    address: 'Rua 24, nº 636, Bairro Martins, Rio Verde - GO',
    phone: '(64) 99273-7883',
    email: 'escolinhadeatletismojp@gmail.com',
    cbatClubCode: '1234',
    cbatClubAcronym: 'EJP',
    ...overrides,
  };
}

export interface SiteApiOptions {
  races?: SiteRace[];
  partners?: SitePartner[];
  activeYear?: number;
  settings?: Partial<SiteSettings>;
  foundation?: Partial<FoundationPublicInfo>;
}

/**
 * A small stateful copy of the site management API: the lists, the writes, and what the real API
 * does on a save (an edit clears `isSample` and `sampleContent`). `calls` records every request
 * as `METHOD path`.
 */
export function mockSiteApi({
  races = [],
  partners = [],
  activeYear = 2027,
  settings = {},
  foundation = {},
}: SiteApiOptions = {}) {
  const initialSettings = makeSettings({ activeCircuitYear: activeYear, ...settings });
  const initialFoundation = makeFoundation(foundation);
  const state = {
    races: [...races],
    partners: [...partners],
    activeYear: initialSettings.activeCircuitYear,
    settings: initialSettings,
    foundation: initialFoundation,
  };
  const calls: string[] = [];
  const bodies: Record<string, unknown[]> = {};
  const record = (method: string, path: string, body?: unknown) => {
    calls.push(`${method} ${path}`);
    if (body !== undefined) (bodies[`${method} ${path}`] ??= []).push(body);
  };
  let nextId = 50;

  const years = () =>
    [...new Set([...state.races.map((race) => race.circuitYear), state.activeYear])].sort();

  server.use(
    http.get('*/api/site/races', ({ request }) => {
      record('GET', '/site/races');
      const raw = new URL(request.url).searchParams.get('year');
      const year = raw ? Number(raw) : state.activeYear;
      return HttpResponse.json({
        year,
        activeYear: state.activeYear,
        years: years(),
        items: state.races.filter((race) => race.circuitYear === year),
      });
    }),
    http.post('*/api/site/races/copy-year', async ({ request }) => {
      const body = (await request.json()) as { fromYear: number; toYear: number };
      record('POST', '/site/races/copy-year', body);
      const source = state.races.filter((race) => race.circuitYear === body.fromYear);
      if (source.length === 0) {
        return HttpResponse.json(errorBody('year_empty', 'O ano de origem não tem corridas.'), {
          status: 404,
        });
      }
      const copies = source.map((race) =>
        makeRace(nextId++, {
          title: race.title,
          circuitYear: body.toYear,
          raceDate: `${body.toYear}${race.raceDate.slice(4)}`,
          isSample: false,
        }),
      );
      state.races.push(...copies);
      return HttpResponse.json({ items: copies }, { status: 201 });
    }),
    http.post('*/api/site/races', async ({ request }) => {
      const body = (await request.json()) as Partial<SiteRace>;
      record('POST', '/site/races', body);
      const race = makeRace(nextId++, {
        ...body,
        imageUrl: body.imageFileId ? `/api/public/media/${body.imageFileId}` : null,
      });
      state.races.push(race);
      return HttpResponse.json(race, { status: 201 });
    }),
    http.patch('*/api/site/races/:id', async ({ request, params }) => {
      const body = (await request.json()) as Partial<SiteRace>;
      record('PATCH', '/site/races/:id', body);
      const index = state.races.findIndex((race) => race.id === params.id);
      const current = state.races[index];
      if (!current) return HttpResponse.json(errorBody('not_found', 'x'), { status: 404 });
      const saved = { ...current, ...body, isSample: false };
      state.races[index] = saved;
      return HttpResponse.json(saved);
    }),
    http.delete('*/api/site/races/:id', ({ params }) => {
      record('DELETE', '/site/races/:id');
      state.races = state.races.filter((race) => race.id !== params.id);
      return new HttpResponse(null, { status: 204 });
    }),
    http.get('*/api/site/partners', () => {
      record('GET', '/site/partners');
      return HttpResponse.json({ items: state.partners });
    }),
    http.post('*/api/site/partners', async ({ request }) => {
      const body = (await request.json()) as Partial<SitePartner>;
      record('POST', '/site/partners', body);
      const partner = makePartner(nextId++, {
        ...body,
        logoUrl: body.logoFileId ? `/api/public/media/${body.logoFileId}` : null,
        position: state.partners.filter((p) => p.kind === body.kind).length,
      });
      state.partners.push(partner);
      return HttpResponse.json(partner, { status: 201 });
    }),
    http.patch('*/api/site/partners/:id', async ({ request, params }) => {
      const body = (await request.json()) as Partial<SitePartner>;
      record('PATCH', '/site/partners/:id', body);
      const index = state.partners.findIndex((partner) => partner.id === params.id);
      const current = state.partners[index];
      if (!current) return HttpResponse.json(errorBody('not_found', 'x'), { status: 404 });
      const saved = { ...current, ...body, isSample: false };
      state.partners[index] = saved;
      return HttpResponse.json(saved);
    }),
    http.delete('*/api/site/partners/:id', ({ params }) => {
      record('DELETE', '/site/partners/:id');
      state.partners = state.partners.filter((partner) => partner.id !== params.id);
      return new HttpResponse(null, { status: 204 });
    }),
    http.post('*/api/site/partners/:id/move', async ({ request, params }) => {
      const body = (await request.json()) as { direction: 'up' | 'down' };
      record('POST', '/site/partners/:id/move', body);
      const moved = state.partners.find((partner) => partner.id === params.id);
      if (!moved) return HttpResponse.json(errorBody('not_found', 'x'), { status: 404 });
      const group = state.partners
        .filter((partner) => partner.kind === moved.kind)
        .sort((a, b) => a.position - b.position);
      const from = group.indexOf(moved);
      const to = body.direction === 'up' ? from - 1 : from + 1;
      const target = group[to];
      if (target) {
        const position = moved.position;
        moved.position = target.position;
        target.position = position;
      }
      return HttpResponse.json({ items: state.partners });
    }),
    http.get('*/api/site/settings', () => {
      record('GET', '/site/settings');
      return HttpResponse.json(state.settings);
    }),
    http.patch('*/api/site/settings', async ({ request }) => {
      const body = (await request.json()) as Partial<SiteSettings>;
      record('PATCH', '/site/settings', body);
      if (body.activeCircuitYear) state.activeYear = body.activeCircuitYear;
      const next: SiteSettings = {
        ...state.settings,
        ...body,
        ...(body.heroImageFileId !== undefined && {
          heroImageUrl: body.heroImageFileId ? `/api/public/media/${body.heroImageFileId}` : null,
        }),
        ...(body.aboutImageFileId !== undefined && {
          aboutImageUrl: body.aboutImageFileId
            ? `/api/public/media/${body.aboutImageFileId}`
            : null,
        }),
        sampleContent: false,
      };
      state.settings = next;
      return HttpResponse.json(next);
    }),
    http.get('*/api/public/site', () => {
      record('GET', '/public/site');
      return HttpResponse.json({
        settings: {
          activeCircuitYear: state.settings.activeCircuitYear,
          heroHeadline: state.settings.heroHeadline,
          heroSubline: state.settings.heroSubline,
          heroImageUrl: state.settings.heroImageUrl,
          aboutText: state.settings.aboutText,
          aboutImageUrl: state.settings.aboutImageUrl,
          aboutNumbers: state.settings.aboutNumbers,
          instagramUrl: state.settings.instagramUrl,
          whatsapp: state.settings.whatsapp,
          openingHours: state.settings.openingHours,
          directionsNote: state.settings.directionsNote,
          mapUrl: state.settings.mapUrl,
        },
        foundation: state.foundation,
        sections: {
          races: state.settings.showRaces,
          about: state.settings.showAbout,
          partners: state.settings.showPartners,
          news: state.settings.showNews,
          events: state.settings.showEvents,
        },
        races: [],
        partners: [],
        news: [],
        events: [],
      });
    }),
    http.post('*/api/site/images', async ({ request }) => {
      const form = await request.formData();
      const purpose = form.get('purpose');
      record('POST', '/site/images', { purpose });
      const fileId = id(nextId++);
      return HttpResponse.json({ fileId, url: `/api/public/media/${fileId}` }, { status: 201 });
    }),
  );

  return { state, calls, bodies };
}

/** Every `/api/site/*` request of the test, to prove a role that may not see the screen sends none. */
export function trackSiteRequests() {
  const requested: string[] = [];
  server.use(
    http.all('*/api/site/*', ({ request }) => {
      requested.push(`${request.method} ${new URL(request.url).pathname}`);
      return HttpResponse.json({});
    }),
  );
  return requested;
}

export function imageFile(name = 'banner.png') {
  return new File([new Uint8Array([137, 80, 78, 71])], name, { type: 'image/png' });
}
