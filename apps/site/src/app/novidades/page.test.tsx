import type { PublicPost, PublicSite } from '@escolinha/api-client';
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PublicPostsResult } from '@/lib/api';

const fetchPublicPostsMock = vi.fn<(cursor?: string) => Promise<PublicPostsResult>>();
const fetchPublicSiteMock = vi.fn<() => Promise<PublicSite | null>>();

vi.mock('@/lib/api', () => ({
  fetchPublicPosts: (cursor?: string) => fetchPublicPostsMock(cursor),
  fetchPublicSite: () => fetchPublicSiteMock(),
}));

import NovidadesPage from './page';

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
    name: 'Escolinha JP',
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

function makePost(index: number): PublicPost {
  return {
    id: `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
    type: 'news',
    title: `Publicação ${index}`,
    day: '2027-04-20',
    body: {
      type: 'document',
      children: [{ type: 'paragraph', children: [{ type: 'text', text: `Resumo ${index}.` }] }],
    },
    images: [],
  };
}

describe('/novidades page', () => {
  beforeEach(() => {
    fetchPublicPostsMock.mockReset();
    fetchPublicSiteMock.mockReset();
    fetchPublicSiteMock.mockResolvedValue(SAMPLE_SITE);
  });

  it('lists 12 posts and renders the Carregar mais cursor link when nextCursor is returned', async () => {
    const items = Array.from({ length: 12 }, (_, idx) => makePost(idx + 1));
    fetchPublicPostsMock.mockResolvedValue({
      status: 'ok',
      page: { items, nextCursor: 'cursor-page-2' },
    });

    const element = await NovidadesPage({ searchParams: Promise.resolve({}) });
    const { container } = render(element);

    expect(screen.getByRole('heading', { level: 1, name: 'Novidades' })).toBeInTheDocument();
    expect(screen.getAllByRole('article')).toHaveLength(12);

    const loadMore = screen.getByRole('link', { name: /Carregar mais/i });
    expect(loadMore).toHaveAttribute('href', '/novidades?cursor=cursor-page-2');
    expect(container.textContent ?? '').not.toMatch(/[\u2013\u2014]/);
  });

  it('renders an empty state when there are no public posts', async () => {
    fetchPublicPostsMock.mockResolvedValue({
      status: 'ok',
      page: { items: [], nextCursor: null },
    });

    const element = await NovidadesPage({ searchParams: Promise.resolve({}) });
    render(element);

    expect(screen.getByText('Nenhuma novidade publicada no momento.')).toBeInTheDocument();
  });
});
