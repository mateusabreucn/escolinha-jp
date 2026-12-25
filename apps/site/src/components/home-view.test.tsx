import type { PublicSite } from '@escolinha/api-client';
import { render, screen, within } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { HomeView } from './home-view';
import { RaceCard } from './race-card';
import { SiteFallback } from './site-fallback';

const FIXED_NOW = new Date('2027-05-01T15:00:00Z');

function sampleSite(overrides?: Partial<PublicSite>): PublicSite {
  const base: PublicSite = {
    settings: {
      activeCircuitYear: 2027,
      heroHeadline: 'Educando e valorizando o atletismo em Rio Verde',
      heroSubline: 'Formação esportiva gratuita e Circuito de Corridas de Rua em Rio Verde.',
      heroImageUrl: '/api/public/media/00000000-0000-4000-8000-000000000001',
      aboutText: {
        type: 'document',
        children: [
          {
            type: 'paragraph',
            children: [
              {
                type: 'text',
                text: 'A Escolinha de Atletismo e Fundação Social JP atua há 17 anos em Rio Verde.',
              },
            ],
          },
        ],
      },
      aboutImageUrl: '/api/public/media/00000000-0000-4000-8000-000000000002',
      aboutNumbers: [
        { value: '17', label: 'anos de atuação como Fundação Social' },
        { value: '4', label: 'etapas no Circuito de Corridas de Rua' },
      ],
      instagramUrl: 'https://www.instagram.com/escolinhajp/',
      whatsapp: '5564992737883',
      openingHours: 'Segunda a sexta, das 7h30 às 11h e das 14h às 17h30',
      directionsNote: 'Sede no Bairro Martins, esquina da Rua 24 com a Av. 77.',
      mapUrl: 'https://www.google.com/maps/search/?api=1&query=Rua+24+636+Rio+Verde+GO',
    },
    foundation: {
      name: 'Escolinha de Atletismo e Fundação Social JP',
      address: 'Rua 24 esq. c/ Av. 77, nº 636, Bairro Martins, CEP 75904-105, Rio Verde, GO',
      phone: '(64) 99273-7883',
      email: 'escolinhadeatletismojp@gmail.com',
      cbatClubCode: '1234',
      cbatClubAcronym: 'EJP',
    },
    sections: {
      races: true,
      about: true,
      partners: true,
      news: true,
      events: true,
    },
    races: [
      {
        id: '00000000-0000-4000-8000-000000000011',
        title: '1ª Etapa',
        raceDate: '2027-04-04',
        city: 'Rio Verde',
        place: 'Parque Interlagos',
        imageUrl: '/api/public/media/00000000-0000-4000-8000-000000000101',
        registrationUrl: 'https://www.correagora.com.br/',
        note: 'Percursos de 5 km e 10 km com largada às 7h',
        status: 'closed',
      },
      {
        id: '00000000-0000-4000-8000-000000000012',
        title: '2ª Etapa',
        raceDate: '2027-06-13',
        city: 'Rio Verde',
        place: 'Avenida Presidente Vargas',
        imageUrl: '/api/public/media/00000000-0000-4000-8000-000000000102',
        registrationUrl: 'https://www.correagora.com.br/etapa-2',
        note: 'Lote 1 até 20/05',
        status: 'open',
      },
      {
        id: '00000000-0000-4000-8000-000000000013',
        title: '3ª Etapa',
        raceDate: '2027-08-22',
        city: 'Jataí',
        place: 'Lago Diacuí',
        imageUrl: '/api/public/media/00000000-0000-4000-8000-000000000103',
        registrationUrl: null,
        note: 'Etapa regional do Sudoeste Goiano',
        status: 'soon',
      },
    ],
    partners: [
      {
        id: '00000000-0000-4000-8000-000000000021',
        kind: 'realization',
        name: 'Escolinha JP',
        logoUrl: '/api/public/media/00000000-0000-4000-8000-000000000201',
        linkUrl: 'https://www.instagram.com/escolinhajp/',
      },
      {
        id: '00000000-0000-4000-8000-000000000022',
        kind: 'sponsor',
        name: 'Açaí Land',
        logoUrl: '/api/public/media/00000000-0000-4000-8000-000000000202',
        linkUrl: null,
      },
    ],
    news: [
      {
        id: '00000000-0000-4000-8000-000000000031',
        type: 'achievement',
        title: 'Atletas de Rio Verde conquistam pódio no estadual',
        day: '2027-04-20',
        body: {
          type: 'document',
          children: [
            {
              type: 'paragraph',
              children: [{ type: 'text', text: 'Resultado de destaque na pista estadual.' }],
            },
          ],
        },
        images: [
          {
            url: '/api/public/media/00000000-0000-4000-8000-000000000301',
            caption: 'Equipe no pódio',
          },
        ],
      },
    ],
    events: [
      {
        id: '00000000-0000-4000-8000-000000000041',
        title: 'Festival de Atletismo Escolar',
        firstDay: '2027-05-15',
        lastDay: '2027-05-15',
        place: 'Estádio Mozart Veloso do Carmo',
      },
    ],
  };

  return {
    ...base,
    ...overrides,
    settings: { ...base.settings, ...overrides?.settings },
    foundation: { ...base.foundation, ...overrides?.foundation },
    sections: { ...base.sections, ...overrides?.sections },
  };
}

describe('RaceCard status button', () => {
  it('renders an external Inscreva-se link when race is open', () => {
    render(
      <RaceCard
        now={FIXED_NOW}
        race={{
          id: '00000000-0000-4000-8000-000000000012',
          title: '2ª Etapa',
          raceDate: '2027-06-13',
          city: 'Rio Verde',
          place: 'Parque Interlagos',
          imageUrl: '/api/public/media/00000000-0000-4000-8000-000000000102',
          registrationUrl: 'https://www.correagora.com.br/etapa-2',
          note: 'Lote 1 até 20/05',
          status: 'open',
        }}
      />,
    );

    const link = screen.getByRole('link', { name: /Inscreva-se/i });
    expect(link).toHaveAttribute('href', 'https://www.correagora.com.br/etapa-2');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  });

  it('renders Inscrições em breve without a registration link when URL is absent', () => {
    render(
      <RaceCard
        now={FIXED_NOW}
        race={{
          id: '00000000-0000-4000-8000-000000000013',
          title: '3ª Etapa',
          raceDate: '2027-08-22',
          city: 'Jataí',
          place: 'Lago Diacuí',
          imageUrl: '/api/public/media/00000000-0000-4000-8000-000000000103',
          registrationUrl: null,
          note: 'Etapa regional',
          status: 'soon',
        }}
      />,
    );

    expect(screen.getByText('Inscrições em breve')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Inscreva-se/i })).not.toBeInTheDocument();
  });

  it('renders Encerrada with no button when the race date has passed', () => {
    render(
      <RaceCard
        now={FIXED_NOW}
        race={{
          id: '00000000-0000-4000-8000-000000000011',
          title: '1ª Etapa',
          raceDate: '2027-04-04',
          city: 'Rio Verde',
          place: 'Parque Interlagos',
          imageUrl: '/api/public/media/00000000-0000-4000-8000-000000000101',
          registrationUrl: 'https://www.correagora.com.br/',
          note: 'Percursos de 5 km e 10 km',
          status: 'closed',
        }}
      />,
    );

    expect(screen.getByText('Encerrada')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Inscreva-se/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});

function hero(): HTMLElement {
  const section = screen.getByRole('heading', { level: 1 }).closest('section');
  if (section === null) throw new Error('The hero has no section.');
  return section;
}

describe('HomeView hero', () => {
  it('leads with the next race, its date and the registration link', () => {
    render(<HomeView now={FIXED_NOW} site={sampleSite()} />);

    expect(within(hero()).getByText('2ª Etapa')).toBeInTheDocument();
    expect(within(hero()).getByText('13 de junho')).toHaveAttribute('datetime', '2027-06-13');
    const link = within(hero()).getByRole('link', { name: /Inscreva-se/ });
    expect(link).toHaveAttribute('href', 'https://www.correagora.com.br/etapa-2');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    expect(within(hero()).getByRole('link', { name: 'Ver todas as etapas' })).toHaveAttribute(
      'href',
      '#circuito',
    );
  });

  it.each([
    ['no link', null],
    ['an unsafe link', 'http://inseguro.example.com'],
  ])('shows the race and date without Inscreva-se when the race has %s', (_name, url) => {
    const races = sampleSite().races.map((race) => ({ ...race, registrationUrl: url }));
    render(<HomeView now={FIXED_NOW} site={sampleSite({ races })} />);

    expect(within(hero()).getByText('2ª Etapa')).toBeInTheDocument();
    expect(within(hero()).getByText('13 de junho')).toBeInTheDocument();
    expect(within(hero()).getByText('Inscrições em breve')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Inscreva-se/ })).not.toBeInTheDocument();
  });

  it('falls back to the headline and the circuit when every race has passed', () => {
    render(<HomeView now={new Date('2027-12-01T15:00:00Z')} site={sampleSite()} />);

    expect(within(hero()).queryByText(/Etapa/)).not.toBeInTheDocument();
    expect(within(hero()).getByRole('link', { name: 'Ver o circuito 2027' })).toHaveAttribute(
      'href',
      '#circuito',
    );
  });

  it.each([
    ['there is no race', { races: [] }],
    [
      'the races section is hidden in the hub',
      { sections: { ...sampleSite().sections, races: false } },
    ],
  ])('falls back to the headline and the address when %s', (_name, overrides) => {
    render(<HomeView now={FIXED_NOW} site={sampleSite(overrides)} />);

    expect(within(hero()).queryByText(/Etapa/)).not.toBeInTheDocument();
    expect(within(hero()).queryByRole('link', { name: /etapas|circuito/ })).toBeNull();
    expect(within(hero()).getByRole('link', { name: 'Onde estamos' })).toHaveAttribute(
      'href',
      '#onde-estamos',
    );
  });

  it('keeps the sub-line of the hub with and without a race', () => {
    const subline = sampleSite().settings.heroSubline!;
    const { rerender } = render(<HomeView now={FIXED_NOW} site={sampleSite()} />);
    expect(within(hero()).getByText(subline)).toBeInTheDocument();
    rerender(<HomeView now={FIXED_NOW} site={sampleSite({ races: [] })} />);
    expect(within(hero()).getByText(subline)).toBeInTheDocument();
  });

  it('shows the photo, and only the panel when the hub has no photo', () => {
    const { rerender } = render(<HomeView now={FIXED_NOW} site={sampleSite()} />);
    expect(within(hero()).getByRole('img')).toHaveAttribute(
      'src',
      sampleSite().settings.heroImageUrl,
    );
    rerender(
      <HomeView
        now={FIXED_NOW}
        site={sampleSite({ settings: { ...sampleSite().settings, heroImageUrl: null } })}
      />,
    );
    expect(within(hero()).queryByRole('img')).not.toBeInTheDocument();
    expect(within(hero()).getByText('2ª Etapa')).toBeInTheDocument();
  });
});

describe('HomeView without JavaScript', () => {
  it('sends no hidden content in the server HTML', () => {
    const html = renderToStaticMarkup(<HomeView now={FIXED_NOW} site={sampleSite()} />);
    expect(html).toContain('Festival de Atletismo Escolar');
    expect(html).not.toMatch(/opacity-0|invisible/);
  });
});

describe('HomeView Quem somos', () => {
  const paragraph = (text: string) => ({
    type: 'paragraph' as const,
    children: [{ type: 'text' as const, text }],
  });
  const siteWithStory = (...texts: string[]) =>
    sampleSite({
      settings: {
        ...sampleSite().settings,
        aboutText: { type: 'document', children: texts.map(paragraph) },
      },
    });

  it('opens a long text with Ler a história completa and keeps all of it in the HTML', () => {
    const lead = 'A Escolinha forma atletas em Rio Verde. '.repeat(8).trim();
    const rest = 'Nosso objetivo é ajudar mais jovens e adultos. '.repeat(8).trim();
    const { container } = render(<HomeView now={FIXED_NOW} site={siteWithStory(lead, rest)} />);

    const details = container.querySelector('#quem-somos details');
    expect(details).not.toBeNull();
    expect(details).not.toHaveAttribute('open');
    expect(details!.querySelector('summary')).toHaveTextContent('Ler a história completa');
    expect(details).toHaveTextContent(rest);
    expect(details).not.toHaveTextContent(lead);
    expect(screen.getByText(lead)).toBeInTheDocument();
  });

  it('shows no button for a short text', () => {
    const { container } = render(
      <HomeView now={FIXED_NOW} site={siteWithStory('Projeto social de atletismo.', 'Venha!')} />,
    );
    expect(container.querySelector('#quem-somos details')).toBeNull();
    expect(screen.getByText('Venha!')).toBeInTheDocument();
  });
});

describe('HomeView keeps every hub field', () => {
  it('shows race place and note, numbers, contact details, news and events', () => {
    render(<HomeView now={FIXED_NOW} site={sampleSite()} />);

    const card = screen.getByRole('heading', { name: '2ª Etapa', level: 3 }).closest('article')!;
    expect(within(card).getByText('13 de junho')).toBeInTheDocument();
    expect(within(card).getByText('Rio Verde, Avenida Presidente Vargas')).toBeInTheDocument();
    expect(within(card).getByText('Lote 1 até 20/05')).toBeInTheDocument();

    expect(screen.getByText('etapas no Circuito de Corridas de Rua')).toBeInTheDocument();
    expect(screen.getByText(/das 7h30 às 11h/)).toBeInTheDocument();
    expect(screen.getByText(/esquina da Rua 24/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /WhatsApp/ })).toHaveAttribute(
      'href',
      'https://wa.me/5564992737883',
    );
    expect(screen.getByRole('link', { name: /conquistam pódio/ })).toBeInTheDocument();
    expect(screen.getByText('Estádio Mozart Veloso do Carmo')).toBeInTheDocument();
    expect(screen.getByText('15/05/2027')).toBeInTheDocument();
  });

  it('gives the contact details once: the footer only has the name and the links', () => {
    render(<HomeView now={FIXED_NOW} site={sampleSite()} />);

    expect(screen.getAllByText('(64) 99273-7883')).toHaveLength(1);
    const footer = screen.getByRole('contentinfo');
    for (const name of [/Instagram/, 'Privacidade', 'Termos']) {
      expect(within(footer).getByRole('link', { name })).toBeInTheDocument();
    }
  });
});

describe('HomeView sections and visibility', () => {
  it('hides sections and removes their header anchors when section switches are false', () => {
    render(
      <HomeView
        now={FIXED_NOW}
        site={sampleSite({
          sections: {
            races: false,
            about: false,
            partners: false,
            news: false,
            events: false,
          },
        })}
      />,
    );

    const header = screen.getByRole('banner');
    expect(within(header).queryByRole('link', { name: 'Corridas' })).not.toBeInTheDocument();
    expect(within(header).queryByRole('link', { name: 'Quem somos' })).not.toBeInTheDocument();
    expect(within(header).queryByRole('link', { name: 'Parceiros' })).not.toBeInTheDocument();
    expect(within(header).queryByRole('link', { name: 'Novidades' })).not.toBeInTheDocument();
    expect(within(header).queryByRole('link', { name: 'Eventos' })).not.toBeInTheDocument();
    expect(within(header).getByRole('link', { name: 'Onde estamos' })).toBeInTheDocument();

    expect(
      screen.queryByRole('heading', { name: /Circuito de Corridas/i }),
    ).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Quem somos' })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Parceiros' })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Novidades' })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Próximos eventos' })).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1 })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Onde estamos' })).toBeInTheDocument();
  });

  it('omits empty sections and their header anchors even when section switches are true', () => {
    render(
      <HomeView
        now={FIXED_NOW}
        site={sampleSite({
          races: [],
          partners: [],
          news: [],
          events: [],
        })}
      />,
    );

    const header = screen.getByRole('banner');
    expect(within(header).queryByRole('link', { name: 'Corridas' })).not.toBeInTheDocument();
    expect(within(header).queryByRole('link', { name: 'Parceiros' })).not.toBeInTheDocument();
    expect(within(header).queryByRole('link', { name: 'Novidades' })).not.toBeInTheDocument();
    expect(within(header).queryByRole('link', { name: 'Eventos' })).not.toBeInTheDocument();
    expect(within(header).getByRole('link', { name: 'Quem somos' })).toBeInTheDocument();
    expect(within(header).getByRole('link', { name: 'Onde estamos' })).toBeInTheDocument();

    expect(
      screen.queryByRole('heading', { name: /Circuito de Corridas/i }),
    ).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Parceiros' })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Novidades' })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Próximos eventos' })).not.toBeInTheDocument();
  });

  it('shows CBAt code only when filled, links only partners with URL, and embeds lazy map', () => {
    const { rerender } = render(<HomeView now={FIXED_NOW} site={sampleSite()} />);

    expect(screen.getByText('Filiada à CBAt, código 1234')).toBeInTheDocument();

    const partnersHeading = screen.getByRole('heading', { name: 'Parceiros' });
    const partnersSection = partnersHeading.closest('section');
    expect(partnersSection).not.toBeNull();
    expect(within(partnersSection!).getByText('Realização')).toBeInTheDocument();
    expect(within(partnersSection!).getByText('Patrocinadores')).toBeInTheDocument();
    expect(within(partnersSection!).getByRole('link', { name: 'Escolinha JP' })).toHaveAttribute(
      'href',
      'https://www.instagram.com/escolinhajp/',
    );
    expect(
      within(partnersSection!).queryByRole('link', { name: 'Açaí Land' }),
    ).not.toBeInTheDocument();
    expect(within(partnersSection!).getByAltText('Açaí Land')).toBeInTheDocument();

    const mapFrame = screen.getByTitle(/Mapa com a localização/i);
    expect(mapFrame).toHaveAttribute('loading', 'lazy');
    const mapsLink = screen.getByRole('link', { name: /Abrir no Google Maps/i });
    expect(mapsLink).toHaveAttribute('target', '_blank');
    expect(mapsLink).toHaveAttribute('rel', 'noopener noreferrer');

    rerender(
      <HomeView
        now={FIXED_NOW}
        site={sampleSite({
          foundation: {
            ...sampleSite().foundation,
            cbatClubCode: null,
          },
        })}
      />,
    );
    expect(screen.queryByText(/Filiada à CBAt/i)).not.toBeInTheDocument();
  });

  it('sandboxes the map iframe and restricts its referrer policy', () => {
    render(<HomeView now={FIXED_NOW} site={sampleSite()} />);

    const mapFrame = screen.getByTitle(/Mapa com a localização/i);
    expect(mapFrame).toHaveAttribute('sandbox', 'allow-scripts allow-same-origin allow-popups');
    expect(mapFrame).toHaveAttribute('referrerpolicy', 'strict-origin-when-cross-origin');
  });

  it('never renders an em-dash or en-dash in any visible text on the home page', () => {
    const { container } = render(<HomeView now={FIXED_NOW} site={sampleSite()} />);
    const visibleText = container.textContent ?? '';
    expect(visibleText.length).toBeGreaterThan(0);
    expect(visibleText).not.toMatch(/[\u2013\u2014]/);
  });

  it('does not render javascript: or http: partner URLs as links (defence in depth)', () => {
    render(
      <HomeView
        now={FIXED_NOW}
        site={sampleSite({
          partners: [
            {
              id: '00000000-0000-4000-8000-000000000023',
              kind: 'sponsor',
              name: 'Parceiro JS',
              logoUrl: '/api/public/media/00000000-0000-4000-8000-000000000203',
              linkUrl: 'javascript:alert(1)',
            },
            {
              id: '00000000-0000-4000-8000-000000000024',
              kind: 'sponsor',
              name: 'Parceiro HTTP',
              logoUrl: '/api/public/media/00000000-0000-4000-8000-000000000204',
              linkUrl: 'http://inseguro.example.com',
            },
          ],
        })}
      />,
    );

    expect(screen.queryByRole('link', { name: 'Parceiro JS' })).not.toBeInTheDocument();
    expect(screen.getByAltText('Parceiro JS')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Parceiro HTTP' })).not.toBeInTheDocument();
    expect(screen.getByAltText('Parceiro HTTP')).toBeInTheDocument();
  });

  it('adds rel="noopener noreferrer nofollow" to Markdown links in Quem somos', () => {
    render(
      <HomeView
        now={FIXED_NOW}
        site={sampleSite({
          settings: {
            ...sampleSite().settings,
            aboutText: {
              type: 'document',
              children: [
                {
                  type: 'paragraph',
                  children: [
                    { type: 'text', text: 'Saiba mais na ' },
                    {
                      type: 'link',
                      href: 'https://www.cbat.org.br/',
                      children: [{ type: 'text', text: 'CBAt' }],
                    },
                  ],
                },
              ],
            },
          },
        })}
      />,
    );

    const link = screen.getByRole('link', { name: 'CBAt' });
    expect(link).toHaveAttribute('href', 'https://www.cbat.org.br/');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer nofollow');
  });
});

describe('SiteFallback', () => {
  it('renders the M9-D20 fallback message with phone and Instagram links and no dashes', () => {
    const { container } = render(<SiteFallback />);

    expect(
      screen.getByRole('heading', {
        level: 1,
        name: 'Estamos atualizando o site. Volte em instantes.',
      }),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /\(64\) 99273-7883/ })).toHaveAttribute(
      'href',
      'tel:+5564992737883',
    );
    const instagram = screen.getByRole('link', { name: /Instagram/i });
    expect(instagram).toHaveAttribute('href', 'https://www.instagram.com/escolinhajp/');
    expect(instagram).toHaveAttribute('target', '_blank');
    expect(instagram).toHaveAttribute('rel', 'noopener noreferrer');

    const visibleText = container.textContent ?? '';
    expect(visibleText).not.toMatch(/[\u2013\u2014]/);
  });
});
