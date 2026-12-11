import { describe, expect, it } from 'vitest';
import {
  excerpt,
  parseMarkdown,
  plainText,
  type MarkdownBlock,
  type MarkdownDocument,
  type MarkdownInline,
} from './markdown.js';
import * as shared from '../index.js';

const text = (value: string): MarkdownInline => ({ type: 'text', text: value });
const lineBreak = (): MarkdownInline => ({ type: 'lineBreak' });
const bold = (...children: MarkdownInline[]): MarkdownInline => ({ type: 'bold', children });
const italic = (...children: MarkdownInline[]): MarkdownInline => ({ type: 'italic', children });
const link = (href: string, ...children: MarkdownInline[]): MarkdownInline => ({
  type: 'link',
  href,
  children,
});
const paragraph = (...children: MarkdownInline[]): MarkdownBlock => ({
  type: 'paragraph',
  children,
});
const bulletList = (...items: MarkdownInline[][]): MarkdownBlock => ({
  type: 'bulletList',
  items,
});
const orderedList = (start: number, ...items: MarkdownInline[][]): MarkdownBlock => ({
  type: 'orderedList',
  start,
  items,
});
const doc = (...children: MarkdownBlock[]): MarkdownDocument => ({
  type: 'document',
  children,
});

const NODE_TYPES = new Set([
  'document',
  'paragraph',
  'bulletList',
  'orderedList',
  'text',
  'bold',
  'italic',
  'link',
  'lineBreak',
]);

/** Every node is a closed tree object. Text lives on `text`; a link's address lives on `href`. */
function assertClosedTextTree(node: unknown): void {
  if (Array.isArray(node)) {
    for (const child of node) assertClosedTextTree(child);
    return;
  }
  expect(node).toEqual(expect.any(Object));
  const record = node as Record<string, unknown>;
  expect(typeof record.type).toBe('string');
  expect(NODE_TYPES.has(record.type as string)).toBe(true);
  expect(record).not.toHaveProperty('html');
  if (record.type === 'text') expect(record.text).toEqual(expect.any(String));
  if (record.type === 'link') {
    expect(record.href).toEqual(expect.any(String));
    expect(record.href).toMatch(/^https?:\/\//i);
  }
  for (const value of Object.values(record)) {
    if (Array.isArray(value)) assertClosedTextTree(value);
  }
}

describe('parseMarkdown constructs', () => {
  it('parses a paragraph of plain text', () => {
    expect(parseMarkdown('Olá, Rio Verde')).toEqual(doc(paragraph(text('Olá, Rio Verde'))));
  });

  it('turns a single newline into a line break inside one paragraph', () => {
    expect(parseMarkdown('linha um\nlinha dois')).toEqual(
      doc(paragraph(text('linha um'), lineBreak(), text('linha dois'))),
    );
  });

  it('turns a blank line into two paragraphs', () => {
    expect(parseMarkdown('primeiro\n\nsegundo')).toEqual(
      doc(paragraph(text('primeiro')), paragraph(text('segundo'))),
    );
  });

  it('parses bold and italic', () => {
    expect(parseMarkdown('um **forte** e *leve*')).toEqual(
      doc(paragraph(text('um '), bold(text('forte')), text(' e '), italic(text('leve')))),
    );
  });

  it('parses italic inside bold', () => {
    expect(parseMarkdown('**forte *e leve* ainda**')).toEqual(
      doc(paragraph(bold(text('forte '), italic(text('e leve')), text(' ainda')))),
    );
  });

  it('parses a labelled https link and a labelled http link', () => {
    expect(parseMarkdown('[site](https://example.com/a)')).toEqual(
      doc(paragraph(link('https://example.com/a', text('site')))),
    );
    expect(parseMarkdown('[site](http://example.com/a)')).toEqual(
      doc(paragraph(link('http://example.com/a', text('site')))),
    );
  });

  it('parses emphasis inside a link label', () => {
    expect(parseMarkdown('[*site*](https://example.com/a)')).toEqual(
      doc(paragraph(link('https://example.com/a', italic(text('site'))))),
    );
  });

  it('parses a bare https url and a bare http url, leaving the trailing period as text', () => {
    expect(parseMarkdown('veja https://example.com/a.')).toEqual(
      doc(
        paragraph(
          text('veja '),
          link('https://example.com/a', text('https://example.com/a')),
          text('.'),
        ),
      ),
    );
    expect(parseMarkdown('veja http://example.com/b agora')).toEqual(
      doc(
        paragraph(
          text('veja '),
          link('http://example.com/b', text('http://example.com/b')),
          text(' agora'),
        ),
      ),
    );
  });

  it('parses bullet lists and numbered lists', () => {
    expect(parseMarkdown('- um\n- dois')).toEqual(doc(bulletList([text('um')], [text('dois')])));
    expect(parseMarkdown('1. um\n2. dois')).toEqual(
      doc(orderedList(1, [text('um')], [text('dois')])),
    );
  });

  it('keeps inline markup inside list items', () => {
    expect(parseMarkdown('- **um** item\n- veja https://example.com/a')).toEqual(
      doc(
        bulletList(
          [bold(text('um')), text(' item')],
          [text('veja '), link('https://example.com/a', text('https://example.com/a'))],
        ),
      ),
    );
  });

  it('starts a numbered list at any positive number', () => {
    expect(parseMarkdown('2. segundo\n3. terceiro')).toEqual(
      doc(orderedList(2, [text('segundo')], [text('terceiro')])),
    );
  });

  it.each([
    ['# Título', '# Título'],
    ['## Título', '## Título'],
    ['![foto](https://example.com/a.png)', '![foto](https://example.com/a.png)'],
    ['| a | b |', '| a | b |'],
    ['~~riscado~~', '~~riscado~~'],
    ['`código`', '`código`'],
    ['0. não é lista', '0. não é lista'],
    ['1.sem espaço', '1.sem espaço'],
    ['  - recuado', '  - recuado'],
  ])('leaves %s as plain text', (input, literal) => {
    const tree = parseMarkdown(input);
    expect(tree).toEqual(doc(paragraph(text(literal))));
    expect(JSON.stringify(tree)).not.toContain('"type":"link"');
  });

  it('leaves a code fence as text with line breaks', () => {
    expect(parseMarkdown('```\nconst x = 1;\n```')).toEqual(
      doc(paragraph(text('```'), lineBreak(), text('const x = 1;'), lineBreak(), text('```'))),
    );
  });
});

describe('parseMarkdown links', () => {
  it.each([
    'javascript:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    'vbscript:msgbox(1)',
    '[x](javascript:alert(1))',
    '[x](data:text/html,hi)',
    '[x](vbscript:msgbox(1))',
    '[x](/relativo)',
    '[x](//cdn.example/a)',
    '[x](https://example.com/a b)',
    'www.example.com',
  ])('keeps %s as text', (input) => {
    const tree = parseMarkdown(input);
    expect(tree).toEqual(doc(paragraph(text(input))));
    expect(JSON.stringify(tree)).not.toContain('"type":"link"');
  });

  it('accepts an http(s) scheme in any case', () => {
    expect(parseMarkdown('[ok](HTTPS://example.com/a)')).toEqual(
      doc(paragraph(link('HTTPS://example.com/a', text('ok')))),
    );
    expect(parseMarkdown('veja HTTP://example.com/a.')).toEqual(
      doc(
        paragraph(
          text('veja '),
          link('HTTP://example.com/a', text('HTTP://example.com/a')),
          text('.'),
        ),
      ),
    );
  });

  it('does not parse bare URLs or nested links inside link labels', () => {
    const withBareUrl = parseMarkdown('[see https://x.com now](https://y.com)');
    expect(withBareUrl).toEqual(
      doc(paragraph(link('https://y.com', text('see https://x.com now')))),
    );

    const urlAsLabel = parseMarkdown('[https://banco.com](https://evil.com)');
    expect(urlAsLabel).toEqual(doc(paragraph(link('https://evil.com', text('https://banco.com')))));

    const boldBareUrl = parseMarkdown('[**see https://x.com**](https://y.com)');
    expect(boldBareUrl).toEqual(
      doc(paragraph(link('https://y.com', bold(text('see https://x.com'))))),
    );
  });
});

describe('parseMarkdown XSS stays text', () => {
  it.each([
    '<script>alert(1)</script>',
    '<img src=x onerror=alert(1)>',
    'javascript:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    '[x](javascript:alert(1))',
    '**<b>**',
    '&lt;script&gt;',
    '&amp;#60;script&amp;#62;',
  ])('returns only text for %s', (input) => {
    const tree = parseMarkdown(input);
    assertClosedTextTree(tree);
    if (input === '**<b>**') {
      expect(tree).toEqual(doc(paragraph(bold(text('<b>')))));
      return;
    }
    expect(tree).toEqual(doc(paragraph(text(input))));
    expect(JSON.stringify(tree)).not.toMatch(/"html"/);
  });
});

describe('parseMarkdown edges', () => {
  it.each(['**sem fechar', '*sem fechar', '[x](https://example.com', '** *'])(
    'does not throw on unclosed markup %s',
    (input) => {
      const tree = parseMarkdown(input);
      expect(tree.type).toBe('document');
      expect(plainText(tree)).toBe(input);
      assertClosedTextTree(tree);
    },
  );

  it('does not throw on nested brackets', () => {
    const input = '[a [b](https://inner.example)](https://outer.example)';
    const tree = parseMarkdown(input);
    assertClosedTextTree(tree);
    expect(tree).toEqual(
      doc(
        paragraph(
          link('https://inner.example', text('a [b')),
          text(']('),
          link('https://outer.example', text('https://outer.example')),
          text(')'),
        ),
      ),
    );
  });

  it('returns an empty document for empty and blank text', () => {
    expect(parseMarkdown('')).toEqual(doc());
    expect(parseMarkdown('\n\n')).toEqual(doc());
    expect(parseMarkdown('   \n\t\n  ')).toEqual(doc());
    expect(plainText(parseMarkdown(''))).toBe('');
    expect(excerpt(parseMarkdown(''), 20)).toEqual(doc());
  });

  it('parses a 5000-character line and a long unclosed run without looping', () => {
    const line = 'á'.repeat(5000);
    const started = Date.now();
    const tree = parseMarkdown(line);
    const stars = parseMarkdown('*'.repeat(5000));
    const brackets = parseMarkdown('['.repeat(2000) + 'https://example.com/a' + ']'.repeat(2000));
    expect(Date.now() - started).toBeLessThan(1000);
    expect(tree).toEqual(doc(paragraph(text(line))));
    expect(plainText(stars)).toHaveLength(5000);
    expect(plainText(brackets).length).toBeGreaterThan(0);
    assertClosedTextTree(tree);
    assertClosedTextTree(stars);
    assertClosedTextTree(brackets);
  });
});

describe('plainText and excerpt', () => {
  it('drops markers and keeps the readable text', () => {
    expect(plainText(parseMarkdown('**forte** e *leve*'))).toBe('forte e leve');
    expect(plainText(parseMarkdown('veja [site](https://example.com/a)'))).toBe('veja site');
    expect(plainText(parseMarkdown('Hello\nworld'))).toBe('Hello\nworld');
    expect(plainText(parseMarkdown('Hello\n\nworld'))).toBe('Hello\nworld');
    expect(plainText(parseMarkdown('- um\n- dois'))).toBe('um\ndois');
    expect(plainText(parseMarkdown('1. um\n2. dois'))).toBe('1. um\n2. dois');
  });

  it('cuts the excerpt on a word and closes the node it was inside', () => {
    const tree = parseMarkdown('**hello world** more text');
    const cut = excerpt(tree, 8);
    expect(plainText(cut)).toBe('hello');
    expect(cut).toEqual(doc(paragraph(bold(text('hello')))));
    assertClosedTextTree(cut);
    expect(JSON.stringify(cut)).not.toContain('**');
  });

  it('keeps a whole word that ends on the limit and drops the next one', () => {
    const tree = parseMarkdown('hello world');
    expect(plainText(excerpt(tree, 5))).toBe('hello');
    expect(plainText(excerpt(tree, 11))).toBe('hello world');
    expect(excerpt(tree, 0)).toEqual(doc());
  });

  it('returns the same tree when the text already fits', () => {
    const tree = parseMarkdown('**ok**');
    expect(excerpt(tree, 10)).toEqual(tree);
  });
});

describe('ordered list numbers', () => {
  it('keeps the written start on the node, in plain text and in an excerpt', () => {
    const tree = parseMarkdown('3. terceiro');
    expect(tree).toEqual(doc(orderedList(3, [text('terceiro')])));
    expect(plainText(tree)).toBe('3. terceiro');
    expect(excerpt(tree, 40)).toEqual(tree);
    expect([...plainText(excerpt(tree, 40))].length).toBe([...plainText(tree)].length);
  });

  it('keeps a year-sized marker instead of dropping the number', () => {
    const tree = parseMarkdown('2026. Foi um grande ano');
    expect(tree).toEqual(doc(orderedList(2026, [text('Foi um grande ano')])));
    expect(plainText(tree)).toBe('2026. Foi um grande ano');
  });

  it.each([
    ['1. ab cd', 6, '1. ab'],
    ['1. abcd\n2. efgh', 8, '1. abcd'],
    ['Oi\n\n1. ab cd', 9, 'Oi\n1. ab'],
    ['1. ab\n2. cd', 20, '1. ab\n2. cd'],
  ])('excerpt of %j at %i code points is %j', (input, max, expected) => {
    const tree = parseMarkdown(input);
    const visible = plainText(excerpt(tree, max));
    expect(visible).toBe(expected);
    expect([...visible].length).toBeLessThanOrEqual(max);
    expect(plainText(tree).startsWith(visible)).toBe(true);
    const list = excerpt(tree, max).children.find((block) => block.type === 'orderedList');
    if (list?.type === 'orderedList') expect(list.start).toBe(1);
  });
});

describe('link parentheses', () => {
  it.each([
    [
      'https://pt.wikipedia.org/wiki/Salto_(esporte)',
      doc(
        paragraph(
          link(
            'https://pt.wikipedia.org/wiki/Salto_(esporte)',
            text('https://pt.wikipedia.org/wiki/Salto_(esporte)'),
          ),
        ),
      ),
    ],
    [
      '[wiki](https://pt.wikipedia.org/wiki/Salto_(esporte))',
      doc(paragraph(link('https://pt.wikipedia.org/wiki/Salto_(esporte)', text('wiki')))),
    ],
    [
      'veja (https://pt.wikipedia.org/wiki/Salto_(esporte)).',
      doc(
        paragraph(
          text('veja ('),
          link(
            'https://pt.wikipedia.org/wiki/Salto_(esporte)',
            text('https://pt.wikipedia.org/wiki/Salto_(esporte)'),
          ),
          text(').'),
        ),
      ),
    ],
    [
      '(https://example.com/a)',
      doc(
        paragraph(
          text('('),
          link('https://example.com/a', text('https://example.com/a')),
          text(')'),
        ),
      ),
    ],
    [
      'https://example.com/a)',
      doc(paragraph(link('https://example.com/a', text('https://example.com/a')), text(')'))),
    ],
    [
      '[nota](https://example.com/Salto_(esporte))',
      doc(paragraph(link('https://example.com/Salto_(esporte)', text('nota')))),
    ],
  ])('keeps balanced parentheses for %s', (input, expected) => {
    expect(parseMarkdown(input)).toEqual(expected);
  });
});

describe('less-than that is not a tag', () => {
  it('parses emphasis when < is not the start of a tag', () => {
    expect(parseMarkdown('Tempo < 12s, **parabéns** a todos ->')).toEqual(
      doc(paragraph(text('Tempo < 12s, '), bold(text('parabéns')), text(' a todos ->'))),
    );
  });

  it.each([
    '<script>alert(1)</script>',
    '<img src="https://example.com/a.png">',
    '</b>',
    '<!DOCTYPE html>',
    '<!-- **no** -->',
    'veja <a href="https://example.com">texto</a>',
  ])('skips the tag-like span in %s without making a link', (input) => {
    const tree = parseMarkdown(input);
    expect(tree).toEqual(doc(paragraph(text(input))));
    expect(JSON.stringify(tree)).not.toContain('"type":"link"');
  });
});

describe('excerpt code points', () => {
  it('does not split an emoji and counts code points', () => {
    expect(plainText(excerpt(parseMarkdown('😀😀'), 1))).toBe('😀');
    expect([...plainText(excerpt(parseMarkdown('😀😀'), 1))].length).toBe(1);
    expect(plainText(excerpt(parseMarkdown('😀😀'), 2))).toBe('😀😀');
    expect(plainText(excerpt(parseMarkdown('ab 😀 cd'), 4))).toBe('ab 😀');
  });
});

describe('asterisk between digits', () => {
  it('leaves 2*50 e 3*20 as text and still parses italic words', () => {
    expect(parseMarkdown('2*50 e 3*20')).toEqual(doc(paragraph(text('2*50 e 3*20'))));
    expect(parseMarkdown('veja *leve* agora')).toEqual(
      doc(paragraph(text('veja '), italic(text('leve')), text(' agora'))),
    );
    expect(parseMarkdown('2**50**')).toEqual(doc(paragraph(text('2'), bold(text('50')))));
    expect(parseMarkdown('*2*')).toEqual(doc(paragraph(italic(text('2')))));
  });
});

describe('parser regressions', () => {
  it('parses CR LF the same way as LF', () => {
    expect(parseMarkdown('linha um\r\nlinha dois')).toEqual(
      doc(paragraph(text('linha um'), lineBreak(), text('linha dois'))),
    );
    expect(parseMarkdown('1. um\r\n2. dois')).toEqual(
      doc(orderedList(1, [text('um')], [text('dois')])),
    );
  });

  it.each(['xhttps://x.com', 'vejahttps://x.com', 'fimhttps://example.com/a'])(
    'does not link a url glued to a word (%s)',
    (input) => {
      expect(parseMarkdown(input)).toEqual(doc(paragraph(text(input))));
      expect(JSON.stringify(parseMarkdown(input))).not.toContain('"type":"link"');
    },
  );

  it.each([
    ['abcd\n\nefgh', 6, 'abcd'],
    ['abcd\n\nefgh', 4, 'abcd'],
    ['- abcd\n- efgh', 6, 'abcd'],
    ['- abcd\n- efgh', 9, 'abcd\nefgh'],
    ['para um\n\npara dois', 10, 'para um'],
  ])('excerpt length across blocks for %j at %i is %j', (input, max, expected) => {
    const tree = parseMarkdown(input);
    const visible = plainText(excerpt(tree, max));
    expect(visible).toBe(expected);
    expect([...visible].length).toBeLessThanOrEqual(max);
    expect(plainText(tree).startsWith(visible)).toBe(true);
  });
});

describe('shared export', () => {
  it('exports the parser and the plain-text helpers', () => {
    expect(shared.parseMarkdown('**ok**')).toEqual(parseMarkdown('**ok**'));
    expect(shared.plainText(shared.parseMarkdown('**ok**'))).toBe('ok');
    expect(shared.excerpt(shared.parseMarkdown('hello world'), 5)).toEqual(
      excerpt(parseMarkdown('hello world'), 5),
    );
  });
});
