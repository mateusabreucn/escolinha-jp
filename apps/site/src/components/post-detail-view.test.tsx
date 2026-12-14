import type { PublicPost } from '@escolinha/api-client';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { PostDetailView } from './post-detail-view';

function samplePost(overrides?: Partial<PublicPost>): PublicPost {
  return {
    id: '00000000-0000-4000-8000-000000000031',
    type: 'achievement',
    title: 'Atletas de Rio Verde conquistam pódio no estadual',
    day: '2027-04-20',
    body: {
      type: 'document',
      children: [
        {
          type: 'paragraph',
          children: [
            { type: 'text', text: 'Confira os resultados em ' },
            {
              type: 'link',
              href: 'https://www.cbat.org.br/resultados',
              children: [{ type: 'text', text: 'site oficial da CBAt' }],
            },
            { type: 'text', text: ' e ignore ' },
            {
              type: 'link',
              href: 'javascript:alert(1)',
              children: [{ type: 'text', text: 'link inseguro' }],
            },
            { type: 'text', text: ' ou <script>alert(2)</script>.' },
          ],
        },
      ],
    },
    images: [
      {
        url: '/api/public/media/00000000-0000-4000-8000-000000000301',
        caption: 'Equipe no pódio estadual',
      },
    ],
    ...overrides,
  };
}

describe('PostDetailView', () => {
  it('renders title, type label, day, safe Markdown link with nofollow, neutralizes unsafe link and raw HTML, shows images and link back', () => {
    const { container } = render(<PostDetailView post={samplePost()} />);

    expect(
      screen.getByRole('heading', {
        level: 1,
        name: 'Atletas de Rio Verde conquistam pódio no estadual',
      }),
    ).toBeInTheDocument();
    expect(screen.getByText('Conquista')).toBeInTheDocument();
    expect(screen.getByText('20/04/2027')).toBeInTheDocument();

    const safeLink = screen.getByRole('link', { name: 'site oficial da CBAt' });
    expect(safeLink).toHaveAttribute('href', 'https://www.cbat.org.br/resultados');
    expect(safeLink).toHaveAttribute('target', '_blank');
    expect(safeLink).toHaveAttribute('rel', 'noopener noreferrer nofollow');

    // Unsafe javascript: link stays plain text, never an anchor.
    expect(screen.queryByRole('link', { name: 'link inseguro' })).not.toBeInTheDocument();
    expect(screen.getByText(/link inseguro/)).toBeInTheDocument();

    // Raw HTML is never injected into the DOM.
    expect(container.querySelector('script')).toBeNull();
    expect(screen.getByText(/<script>alert\(2\)<\/script>/)).toBeInTheDocument();

    // Image and caption render.
    expect(screen.getByAltText('Equipe no pódio estadual')).toHaveAttribute(
      'src',
      '/api/public/media/00000000-0000-4000-8000-000000000301',
    );
    expect(screen.getByText('Equipe no pódio estadual')).toBeInTheDocument();

    // Link back to /novidades.
    const backLinks = screen.getAllByRole('link', { name: /Voltar para novidades/i });
    expect(backLinks.length).toBeGreaterThan(0);
    expect(backLinks[0]).toHaveAttribute('href', '/novidades');

    // No em-dash or en-dash in visible text.
    expect(container.textContent ?? '').not.toMatch(/[\u2013\u2014]/);
  });
});
