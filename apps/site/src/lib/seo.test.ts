import type { PublicPost, PublicSite } from '@escolinha/api-client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  absoluteUrl,
  buildArticleJsonLd,
  buildSportsOrganizationJsonLd,
  getSiteUrl,
  serializeJsonLd,
} from './seo';

const SITE_URL = 'https://escolinhajp.com.br';

const SAMPLE_SITE: PublicSite = {
  settings: {
    activeCircuitYear: 2027,
    heroHeadline: 'Escolinha JP',
    heroSubline: 'Atletismo em Rio Verde.',
    heroImageUrl: '/api/public/media/00000000-0000-4000-8000-000000000001',
    aboutText: null,
    aboutImageUrl: null,
    aboutNumbers: [],
    instagramUrl: 'https://www.instagram.com/escolinhajp/',
    whatsapp: null,
    openingHours: null,
    directionsNote: null,
    mapUrl: null,
  },
  foundation: {
    name: 'Escolinha de Atletismo e Fundação Social JP',
    address: 'Rua 24, nº 636, Bairro Martins, Rio Verde, GO',
    phone: '(64) 99273-7883',
    email: 'escolinhadeatletismojp@gmail.com',
    cbatClubCode: '1234',
    cbatClubAcronym: 'EJP',
  },
  sections: { races: true, about: true, partners: true, news: true, events: true },
  races: [],
  partners: [],
  news: [],
  events: [],
};

const SAMPLE_POST: PublicPost = {
  id: '00000000-0000-4000-8000-000000000031',
  type: 'achievement',
  title: 'Pódio estadual </script><script>alert(1)</script>',
  day: '2027-04-20',
  body: {
    type: 'document',
    children: [{ type: 'paragraph', children: [{ type: 'text', text: 'Resultado oficial.' }] }],
  },
  images: [{ url: '/api/public/media/00000000-0000-4000-8000-000000000301', caption: 'Pódio' }],
};

describe('SEO JSON-LD builders', () => {
  it('builds SportsOrganization JSON-LD with CBAt identifier, contact and Instagram', () => {
    const ld = buildSportsOrganizationJsonLd(SAMPLE_SITE, SITE_URL);

    expect(ld).toMatchObject({
      '@context': 'https://schema.org',
      '@type': 'SportsOrganization',
      name: 'Escolinha de Atletismo e Fundação Social JP',
      url: SITE_URL,
      telephone: '(64) 99273-7883',
      email: 'escolinhadeatletismojp@gmail.com',
      sameAs: ['https://www.instagram.com/escolinhajp/'],
      identifier: {
        '@type': 'PropertyValue',
        propertyID: 'CBAt',
        value: '1234',
        name: 'EJP',
      },
    });
  });

  it('builds Article JSON-LD with absolute image URL and no author, and escapes closing script tags', () => {
    const ld = buildArticleJsonLd(SAMPLE_POST, 'Escolinha JP', SITE_URL);

    expect(ld).toMatchObject({
      '@context': 'https://schema.org',
      '@type': 'Article',
      headline: SAMPLE_POST.title,
      datePublished: '2027-04-20',
      url: 'https://escolinhajp.com.br/novidades/00000000-0000-4000-8000-000000000031',
      image: ['https://escolinhajp.com.br/api/public/media/00000000-0000-4000-8000-000000000301'],
      description: 'Resultado oficial.',
    });
    expect(ld).not.toHaveProperty('author');

    const serialized = serializeJsonLd(ld);
    expect(serialized).not.toContain('</script>');
    expect(serialized).toContain('\\u003c/script>');
  });
});

describe('getSiteUrl (runtime, one image for every environment)', () => {
  afterEach(() => vi.unstubAllEnvs());

  it.each(['https://hml.mateusdev.io', 'https://escolinhajp.com.br'])(
    'follows NEXT_PUBLIC_SITE_URL=%s on every call',
    (value) => {
      vi.stubEnv('NEXT_PUBLIC_SITE_URL', value);
      expect(getSiteUrl()).toBe(value);
      expect(absoluteUrl('/termos')).toBe(`${value}/termos`);
    },
  );

  it('falls back to the production domain when the value is missing or unsafe', () => {
    for (const value of ['', 'javascript:alert(1)', 'not a url']) {
      vi.stubEnv('NEXT_PUBLIC_SITE_URL', value);
      expect(getSiteUrl()).toBe('https://escolinhajp.com.br');
    }
  });
});
