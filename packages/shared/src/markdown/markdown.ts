/**
 * Limited Markdown (M8-D5). The tree is the only output: callers render nodes as elements,
 * so a post can never become raw HTML. Anything outside the subset stays in text nodes.
 */

export type MarkdownText = { type: 'text'; text: string };
export type MarkdownLineBreak = { type: 'lineBreak' };
export type MarkdownBold = { type: 'bold'; children: MarkdownInline[] };
export type MarkdownItalic = { type: 'italic'; children: MarkdownInline[] };
export type MarkdownLink = { type: 'link'; href: string; children: MarkdownInline[] };
export type MarkdownInline =
  MarkdownText | MarkdownLineBreak | MarkdownBold | MarkdownItalic | MarkdownLink;

export type MarkdownParagraph = { type: 'paragraph'; children: MarkdownInline[] };
export type MarkdownBulletList = { type: 'bulletList'; items: MarkdownInline[][] };
export type MarkdownOrderedList = { type: 'orderedList'; items: MarkdownInline[][] };
export type MarkdownBlock = MarkdownParagraph | MarkdownBulletList | MarkdownOrderedList;
export type MarkdownDocument = { type: 'document'; children: MarkdownBlock[] };

const BULLET = /^- (.*)$/;
const ORDERED = /^([1-9]\d*)\. (.*)$/;
const BARE_URL = /^https?:\/\/[^\s<>'"()[\]]+/i;
const TRAILING_PUNCTUATION = /[.,;:!?]+$/;

/** `http:` and `https:` only. `javascript:`, `data:`, relative and protocol-relative stay text. */
function isHttpUrl(value: string): boolean {
  if (!/^https?:\/\//i.test(value) || /\s/.test(value)) return false;
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

function mergeText(nodes: MarkdownInline[]): MarkdownInline[] {
  const merged: MarkdownInline[] = [];
  for (const node of nodes) {
    const previous = merged[merged.length - 1];
    if (node.type === 'text' && previous?.type === 'text') {
      previous.text += node.text;
      continue;
    }
    merged.push(node);
  }
  return merged;
}

/**
 * The next closer that wraps a non-empty run. Leading or trailing spaces are not emphasis,
 * so `** bold **` stays text. Returns null when the marker is unclosed.
 */
function findEmphasis(
  line: string,
  start: number,
  marker: '**' | '*',
): { inner: string; next: number } | null {
  const from = start + marker.length;
  let search = from;
  while (search < line.length) {
    const at = line.indexOf(marker, search);
    if (at === -1) return null;
    if (marker === '*' && line[at + 1] === '*') {
      search = at + 2;
      continue;
    }
    const inner = line.slice(from, at);
    // A run of asterisks is not emphasis: the markers would disappear from the plain text.
    if (inner.length > 0 && /[^*]/.test(inner) && !/^[\t ]/.test(inner) && !/[\t ]$/.test(inner)) {
      return { inner, next: at + marker.length };
    }
    search = at + marker.length;
  }
  return null;
}

/** A whole image span, including its address, so `![alt](https://…)` is not a link. */
function matchImage(line: string, start: number): string | null {
  return /^!\[[^\]]*\]\([^)\n]*\)/.exec(line.slice(start))?.[0] ?? null;
}

/**
 * `[label](url)` when it is a real http(s) link, otherwise the whole span as text.
 * A rejected target (`javascript:`, a space, a relative path) is not scanned again,
 * so a bare URL hiding inside it cannot become a link.
 */
function matchLink(line: string, start: number): { node: MarkdownInline; next: number } | null {
  const labelEnd = line.indexOf(']', start + 1);
  if (labelEnd === -1 || line[labelEnd + 1] !== '(') return null;
  const urlEnd = line.indexOf(')', labelEnd + 2);
  if (urlEnd === -1) return null;
  const raw = line.slice(start, urlEnd + 1);
  const label = line.slice(start + 1, labelEnd);
  const href = line.slice(labelEnd + 2, urlEnd).trim();
  if (label.length > 0 && isHttpUrl(href)) {
    return { node: { type: 'link', href, children: parseInlines(label) }, next: urlEnd + 1 };
  }
  return { node: { type: 'text', text: raw }, next: urlEnd + 1 };
}

function matchBareUrl(line: string, start: number): { href: string; next: number } | null {
  const previous = start > 0 ? line[start - 1] : '';
  if (previous !== undefined && previous !== '' && /[A-Za-z0-9/]/.test(previous)) return null;
  const match = BARE_URL.exec(line.slice(start));
  if (!match) return null;
  const href = match[0].replace(TRAILING_PUNCTUATION, '');
  if (!isHttpUrl(href)) return null;
  return { href, next: start + href.length };
}

function parseInlines(line: string): MarkdownInline[] {
  const nodes: MarkdownInline[] = [];
  let buffer = '';
  const flush = () => {
    if (buffer.length === 0) return;
    nodes.push({ type: 'text', text: buffer });
    buffer = '';
  };

  let index = 0;
  while (index < line.length) {
    const image = line.startsWith('![', index) ? matchImage(line, index) : null;
    if (image !== null) {
      buffer += image;
      index += image.length;
      continue;
    }

    if (line[index] === '<') {
      const close = line.indexOf('>', index + 1);
      if (close !== -1) {
        buffer += line.slice(index, close + 1);
        index = close + 1;
        continue;
      }
    }

    if (line[index] === '[') {
      const linked = matchLink(line, index);
      if (linked !== null) {
        flush();
        nodes.push(linked.node);
        index = linked.next;
        continue;
      }
    }

    if (line[index] === '*' && !/[^*]/.test(line.slice(index))) {
      buffer += line.slice(index);
      break;
    }

    if (line.startsWith('**', index)) {
      const emphasis = findEmphasis(line, index, '**');
      if (emphasis !== null) {
        flush();
        nodes.push({ type: 'bold', children: parseInlines(emphasis.inner) });
        index = emphasis.next;
        continue;
      }
    }

    if (line[index] === '*' && line[index + 1] !== '*') {
      const emphasis = findEmphasis(line, index, '*');
      if (emphasis !== null) {
        flush();
        nodes.push({ type: 'italic', children: parseInlines(emphasis.inner) });
        index = emphasis.next;
        continue;
      }
    }

    const bare = matchBareUrl(line, index);
    if (bare !== null) {
      flush();
      nodes.push({ type: 'link', href: bare.href, children: [{ type: 'text', text: bare.href }] });
      index = bare.next;
      continue;
    }

    buffer += line[index];
    index += 1;
  }

  flush();
  return mergeText(nodes);
}

function parseItems(
  lines: string[],
  start: number,
  pattern: RegExp,
): { items: MarkdownInline[][]; next: number } {
  const items: MarkdownInline[][] = [];
  let index = start;
  while (index < lines.length) {
    const match = pattern.exec(lines[index] ?? '');
    if (match === null) break;
    items.push(parseInlines(match[match.length - 1] ?? ''));
    index += 1;
  }
  return { items, next: index };
}

/** Parses post text into a document tree. Unclosed markup and long lines stay text; it does not throw. */
export function parseMarkdown(text: string): MarkdownDocument {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  if (lines[lines.length - 1] === '') lines.pop();

  const blocks: MarkdownBlock[] = [];
  let index = 0;
  while (index < lines.length) {
    const line = lines[index] ?? '';
    if (line.trim() === '') {
      index += 1;
      continue;
    }

    if (BULLET.test(line)) {
      const parsed = parseItems(lines, index, BULLET);
      blocks.push({ type: 'bulletList', items: parsed.items });
      index = parsed.next;
      continue;
    }

    if (ORDERED.test(line)) {
      const parsed = parseItems(lines, index, ORDERED);
      blocks.push({ type: 'orderedList', items: parsed.items });
      index = parsed.next;
      continue;
    }

    const paragraphLines: string[] = [];
    while (index < lines.length) {
      const current = lines[index] ?? '';
      if (current.trim() === '' || BULLET.test(current) || ORDERED.test(current)) break;
      paragraphLines.push(current);
      index += 1;
    }

    const children: MarkdownInline[] = [];
    paragraphLines.forEach((paragraphLine, lineIndex) => {
      if (lineIndex > 0) children.push({ type: 'lineBreak' });
      children.push(...parseInlines(paragraphLine));
    });
    blocks.push({ type: 'paragraph', children });
  }

  return { type: 'document', children: blocks };
}

function plainInlines(nodes: MarkdownInline[]): string {
  let value = '';
  for (const node of nodes) {
    if (node.type === 'text') value += node.text;
    else if (node.type === 'lineBreak') value += '\n';
    else value += plainInlines(node.children);
  }
  return value;
}

function plainBlock(block: MarkdownBlock): string {
  if (block.type === 'paragraph') return plainInlines(block.children);
  return block.items.map((item) => plainInlines(item)).join('\n');
}

/** Readable text of a tree, with markers removed, for previews. */
export function plainText(tree: MarkdownDocument): string {
  return tree.children.map((block) => plainBlock(block)).join('\n');
}

function wordCut(text: string, maxChars: number): number {
  let end = maxChars;
  const next = text[end] ?? '';
  const previous = text[end - 1] ?? '';
  if (end < text.length && !/\s/.test(next) && !/\s/.test(previous)) {
    while (end > 0 && !/\s/.test(text[end - 1] ?? '')) end -= 1;
  }
  while (end > 0 && /\s/.test(text[end - 1] ?? '')) end -= 1;
  // A single word longer than the budget is cut inside the text node, which stays closed.
  return end === 0 ? maxChars : end;
}

function sliceInlines(nodes: MarkdownInline[], state: { left: number }): MarkdownInline[] {
  const sliced: MarkdownInline[] = [];
  for (const node of nodes) {
    if (state.left <= 0) break;
    if (node.type === 'text') {
      const piece = node.text.slice(0, state.left);
      state.left -= piece.length;
      if (piece.length > 0) sliced.push({ type: 'text', text: piece });
      continue;
    }
    if (node.type === 'lineBreak') {
      state.left -= 1;
      sliced.push({ type: 'lineBreak' });
      continue;
    }
    const children = sliceInlines(node.children, state);
    if (children.length === 0) continue;
    if (node.type === 'bold') sliced.push({ type: 'bold', children });
    else if (node.type === 'italic') sliced.push({ type: 'italic', children });
    else sliced.push({ type: 'link', href: node.href, children });
  }
  return sliced;
}

function sliceBlock(block: MarkdownBlock, state: { left: number }): MarkdownBlock | null {
  if (block.type === 'paragraph') {
    const children = sliceInlines(block.children, state);
    return children.length > 0 ? { type: 'paragraph', children } : null;
  }
  const items: MarkdownInline[][] = [];
  for (let index = 0; index < block.items.length; index += 1) {
    if (state.left <= 0) break;
    if (index > 0) {
      if (state.left <= 1) break;
      state.left -= 1;
    }
    items.push(sliceInlines(block.items[index] ?? [], state));
  }
  if (items.length === 0) return null;
  return block.type === 'bulletList'
    ? { type: 'bulletList', items }
    : { type: 'orderedList', items };
}

function sliceDocument(tree: MarkdownDocument, budget: number): MarkdownDocument {
  const state = { left: budget };
  const children: MarkdownBlock[] = [];
  for (let index = 0; index < tree.children.length; index += 1) {
    if (state.left <= 0) break;
    if (index > 0) {
      if (state.left <= 1) break;
      state.left -= 1;
    }
    const block = tree.children[index];
    if (block === undefined) break;
    const sliced = sliceBlock(block, state);
    if (sliced !== null) children.push(sliced);
  }
  return { type: 'document', children };
}

/**
 * A closed prefix of `tree` whose plain text ends on a word and is at most `maxChars`.
 * Cutting inside bold, italic or a link keeps that node closed; it never leaves a marker open.
 */
export function excerpt(tree: MarkdownDocument, maxChars: number): MarkdownDocument {
  if (!Number.isFinite(maxChars) || maxChars <= 0) return { type: 'document', children: [] };
  const budget = Math.floor(maxChars);
  const full = plainText(tree);
  if (full.length <= budget) return tree;
  const end = wordCut(full, budget);
  if (end <= 0) return { type: 'document', children: [] };
  return sliceDocument(tree, end);
}
