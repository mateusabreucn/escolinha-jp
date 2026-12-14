import type { PublicPost, PublicSite } from '@escolinha/api-client';
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PublicPostResult } from '@/lib/api';

const notFoundMock = vi.fn<() => never>(() => {
  throw new Error('NEXT_NOT_FOUND');
});
const fetchPublicPostMock = vi.fn<(id: string) => Promise<PublicPostResult>>();
const fetchPublicSiteMock = vi.fn<() => Promise<PublicSite | null>>();

vi.mock('next/navigation', () => ({
  notFound: () => notFoundMock(),
}));

vi.mock('@/lib/api', () => ({
  fetchPublicPost: (id: string) => fetchPublicPostMock(id),
  fetchPublicSite: () => fetchPublicSiteMock(),
}));

import PostPage from './page';

const SAMPLE_SITE: PublicSite = {
  settings: {
    activeCircuitYear: 2027,
    heroHeadline: 'Escolinha JP',
    heroSubline: 'Atletismo em Rio Verde.',
    heroImageUrl: null,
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
    address: 'Rio Verde, GO',
    phone: '(64) 99273-7883',
    email: 'escolinhadeatletismojp@gmail.com',
    cbatClubCode: null,
    cbatClubAcronym: null,
  },
  sections: { races: false, about: false, partners: false, news: true, events: false },
  races: [],
  partners: [],
  news: [],
  events: [],
};

const SAMPLE_POST: PublicPost = {
  id: '00000000-0000-4000-8000-000000000031',
  type: 'news',
  title: 'Inscrições abertas para o circuito',
  day: '2027-04-20',
  body: {
    type: 'document',
    children: [{ type: 'paragraph', children: [{ type: 'text', text: 'Venha correr.' }] }],
  },
  images: [],
};

describe('/novidades/[id] page', () => {
  beforeEach(() => {
    notFoundMock.mockClear();
    fetchPublicPostMock.mockReset();
    fetchPublicSiteMock.mockReset();
  });

  it('calls notFound() for a missing or non-public post (404)', async () => {
    fetchPublicPostMock.mockResolvedValue({ status: 'not_found' });
    fetchPublicSiteMock.mockResolvedValue(SAMPLE_SITE);

    await expect(PostPage({ params: Promise.resolve({ id: 'missing-id' }) })).rejects.toThrow(
      'NEXT_NOT_FOUND',
    );
    expect(notFoundMock).toHaveBeenCalledTimes(1);
  });

  it('renders the post and Article JSON-LD when the post exists', async () => {
    fetchPublicPostMock.mockResolvedValue({ status: 'ok', post: SAMPLE_POST });
    fetchPublicSiteMock.mockResolvedValue(SAMPLE_SITE);

    const element = await PostPage({ params: Promise.resolve({ id: SAMPLE_POST.id }) });
    const { container } = render(element);

    expect(
      screen.getByRole('heading', { level: 1, name: 'Inscrições abertas para o circuito' }),
    ).toBeInTheDocument();

    const ldScript = container.querySelector('script[type="application/ld+json"]');
    expect(ldScript).not.toBeNull();
    const jsonLd = JSON.parse(ldScript!.textContent ?? '{}') as Record<string, unknown>;
    expect(jsonLd['@type']).toBe('Article');
    expect(jsonLd.headline).toBe('Inscrições abertas para o circuito');
    expect(jsonLd.datePublished).toBe('2027-04-20');
    expect(jsonLd).not.toHaveProperty('author');
  });
});
