import { parseMarkdown, type MarkdownDocument } from '@escolinha/shared';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { MarkdownView } from './markdown-view';

describe('MarkdownView', () => {
  it('renders paragraphs, line breaks, bold, italic, bullet lists and ordered lists', () => {
    const text = [
      'Treino **importante** na *pista*.\nChegue 15 min antes.',
      '',
      '- Tênis de corrida',
      '- Garrafa de água',
      '',
      '3. Aquecimento',
      '4. Tiros de 100m',
    ].join('\n');

    const { container } = render(<MarkdownView text={text} />);

    expect(screen.getByText('importante').tagName).toBe('STRONG');
    expect(screen.getByText('pista').tagName).toBe('EM');
    expect(container.querySelector('br')).not.toBeNull();

    const lists = screen.getAllByRole('list');
    expect(lists).toHaveLength(2);
    expect(lists[0]?.tagName).toBe('UL');
    expect(lists[1]?.tagName).toBe('OL');
    expect(lists[1]).toHaveAttribute('start', '3');
    expect(screen.getByText('Tênis de corrida')).toBeVisible();
    expect(screen.getByText('Aquecimento')).toBeVisible();
  });

  it('renders valid http(s) links with target="_blank" and rel="noopener noreferrer"', () => {
    render(
      <MarkdownView text="Veja o [regulamento](https://escolinhajp.org.br/regras) ou https://cbat.org.br." />,
    );

    const namedLink = screen.getByRole('link', { name: 'regulamento' });
    expect(namedLink).toHaveAttribute('href', 'https://escolinhajp.org.br/regras');
    expect(namedLink).toHaveAttribute('target', '_blank');
    expect(namedLink).toHaveAttribute('rel', 'noopener noreferrer');

    const bareLink = screen.getByRole('link', { name: 'https://cbat.org.br' });
    expect(bareLink).toHaveAttribute('href', 'https://cbat.org.br');
    expect(bareLink).toHaveAttribute('target', '_blank');
    expect(bareLink).toHaveAttribute('rel', 'noopener noreferrer');
  });

  it('renders XSS vectors as plain text and creates no script, img or unsafe anchor', () => {
    const xss = [
      '<script>alert(1)</script>',
      '<img src="x" onerror="alert(1)">',
      '[clique](javascript:alert(1))',
      '[dado](data:text/html,<b>x</b>)',
    ].join('\n');

    const { container } = render(<MarkdownView text={xss} />);

    expect(container.querySelector('script')).toBeNull();
    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('a')).toBeNull();
    expect(container.textContent).toContain('<script>alert(1)</script>');
    expect(container.textContent).toContain('<img src="x" onerror="alert(1)">');
    expect(container.textContent).toContain('[clique](javascript:alert(1))');
    expect(container.textContent).toContain('[dado](data:text/html,<b>x</b>)');
  });

  it('refuses unsafe href schemes even when given a pre-built tree', () => {
    const unsafeTree: MarkdownDocument = {
      type: 'document',
      children: [
        {
          type: 'paragraph',
          children: [
            {
              type: 'link',
              href: 'javascript:alert(1)',
              children: [{ type: 'text', text: 'clique aqui' }],
            },
          ],
        },
      ],
    };

    const { container } = render(<MarkdownView tree={unsafeTree} />);
    expect(container.querySelector('a')).toBeNull();
    expect(screen.getByText('clique aqui')).toBeVisible();
  });

  it('renders a pre-parsed tree directly', () => {
    const tree = parseMarkdown('Aviso **fixado**');
    render(<MarkdownView tree={tree} />);
    expect(screen.getByText('fixado').tagName).toBe('STRONG');
  });

  it('never nests anchors and discloses the real host when a URL-like label points elsewhere', () => {
    const text = [
      '[see https://x.com now](https://y.com)',
      '[https://banco.com](https://evil.com)',
      '[http://banco.com/login](https://evil.com/phish)',
      '[www.banco.com](https://evil.com)',
      '[**https://banco.com**](https://evil.com)',
      '[https://banco.com](https://banco.com/conta)',
      '[www.banco.com](https://www.banco.com/inicio)',
    ].join('\n\n');

    const { container } = render(<MarkdownView text={text} />);

    expect(container.querySelector('a a')).toBeNull();

    const links = screen.getAllByRole('link');
    expect(links).toHaveLength(7);

    expect(links[0]).toHaveAttribute('href', 'https://y.com');
    expect(links[0]).toHaveTextContent('see https://x.com now');

    expect(links[1]).toHaveAttribute('href', 'https://evil.com');
    expect(links[1]).toHaveTextContent('https://banco.com (evil.com)');

    expect(links[2]).toHaveAttribute('href', 'https://evil.com/phish');
    expect(links[2]).toHaveTextContent('http://banco.com/login (evil.com)');

    expect(links[3]).toHaveAttribute('href', 'https://evil.com');
    expect(links[3]).toHaveTextContent('www.banco.com (evil.com)');

    expect(links[4]).toHaveAttribute('href', 'https://evil.com');
    expect(links[4]).toHaveTextContent('https://banco.com (evil.com)');

    expect(links[5]).toHaveAttribute('href', 'https://banco.com/conta');
    expect(links[5]).toHaveTextContent('https://banco.com');
    expect(links[5]?.textContent).not.toContain('(banco.com)');

    expect(links[6]).toHaveAttribute('href', 'https://www.banco.com/inicio');
    expect(links[6]).toHaveTextContent('www.banco.com');
    expect(links[6]?.textContent).not.toContain('(www.banco.com)');
  });
});
