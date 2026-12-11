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
export type MarkdownOrderedList = {
  type: 'orderedList';
  /** Number of the first item, as written (`3.` → 3). Later items count up from here. */
  start: number;
  items: MarkdownInline[][];
};
export type MarkdownBlock = MarkdownParagraph | MarkdownBulletList | MarkdownOrderedList;
export type MarkdownDocument = { type: 'document'; children: MarkdownBlock[] };

const BULLET = /^- (.*)$/;
const ORDERED = /^([1-9]\d*)\. (.*)$/;
const TRAILING_PUNCTUATION = /[.,;:!?]+$/;
/** Stops a bare URL. Parentheses are handled separately so a balanced pair can stay inside. */
const URL_STOP = /[\s<>'"[\]]/;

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
    // `2*50` is a product, not italic. A single asterisk between digits does not close.
    if (marker === '*' && betweenDigits(line, at)) {
      search = at + 1;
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
/** Index of the `)` that closes the `(` at `open`, allowing balanced pairs inside. */
function matchingParen(line: string, open: number): number | null {
  let depth = 1;
  let index = open + 1;
  while (index < line.length && depth > 0) {
    const char = line[index];
    if (char === '(') depth += 1;
    else if (char === ')') depth -= 1;
    if (depth > 0) index += 1;
  }
  return depth === 0 ? index : null;
}

function matchLink(line: string, start: number): { node: MarkdownInline; next: number } | null {
  const labelEnd = line.indexOf(']', start + 1);
  if (labelEnd === -1 || line[labelEnd + 1] !== '(') return null;
  const urlEnd = matchingParen(line, labelEnd + 1);
  if (urlEnd === null) return null;
  const raw = line.slice(start, urlEnd + 1);
  const label = line.slice(start + 1, labelEnd);
  const href = line.slice(labelEnd + 2, urlEnd).trim();
  if (label.length > 0 && isHttpUrl(href)) {
    return { node: { type: 'link', href, children: parseInlines(label, false) }, next: urlEnd + 1 };
  }
  return { node: { type: 'text', text: raw }, next: urlEnd + 1 };
}

function matchBareUrl(line: string, start: number): { href: string; next: number } | null {
  const previous = start > 0 ? line[start - 1] : '';
  if (previous !== undefined && previous !== '' && /[A-Za-z0-9/]/.test(previous)) return null;
  if (!/^https?:\/\//i.test(line.slice(start))) return null;

  // A `)` that was never opened stays outside the URL, so `(https://…)` keeps its wrappers.
  // A balanced pair, as in `Salto_(esporte)`, stays inside.
  let index = start;
  let depth = 0;
  let lastBalanced = start;
  while (index < line.length) {
    const char = line[index] ?? '';
    if (URL_STOP.test(char)) break;
    if (char === '(') {
      depth += 1;
      index += 1;
      continue;
    }
    if (char === ')') {
      if (depth === 0) break;
      depth -= 1;
      index += 1;
      if (depth === 0) lastBalanced = index;
      continue;
    }
    index += 1;
    if (depth === 0) lastBalanced = index;
  }

  const href = line.slice(start, lastBalanced).replace(TRAILING_PUNCTUATION, '');
  if (!isHttpUrl(href)) return null;
  return { href, next: start + href.length };
}

function betweenDigits(line: string, index: number): boolean {
  return /\d/.test(line[index - 1] ?? '') && /\d/.test(line[index + 1] ?? '');
}

/** `<script>`, `</b>` and `<!DOCTYPE` — not a comparison such as `< 12`. */
function looksLikeTag(line: string, index: number): boolean {
  return /[A-Za-z/!]/.test(line[index + 1] ?? '');
}

function parseInlines(line: string, allowLinks = true): MarkdownInline[] {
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

    if (line[index] === '<' && looksLikeTag(line, index)) {
      const close = line.indexOf('>', index + 1);
      if (close !== -1) {
        buffer += line.slice(index, close + 1);
        index = close + 1;
        continue;
      }
    }

    if (allowLinks && line[index] === '[') {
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
        nodes.push({ type: 'bold', children: parseInlines(emphasis.inner, allowLinks) });
        index = emphasis.next;
        continue;
      }
    }

    if (line[index] === '*' && line[index + 1] !== '*' && !betweenDigits(line, index)) {
      const emphasis = findEmphasis(line, index, '*');
      if (emphasis !== null) {
        flush();
        nodes.push({ type: 'italic', children: parseInlines(emphasis.inner, allowLinks) });
        index = emphasis.next;
        continue;
      }
    }

    if (allowLinks) {
      const bare = matchBareUrl(line, index);
      if (bare !== null) {
        flush();
        nodes.push({
          type: 'link',
          href: bare.href,
          children: [{ type: 'text', text: bare.href }],
        });
        index = bare.next;
        continue;
      }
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

function parseOrderedItems(
  lines: string[],
  start: number,
): { items: MarkdownInline[][]; next: number; startAt: number } {
  const items: MarkdownInline[][] = [];
  let index = start;
  let startAt = 1;
  while (index < lines.length) {
    const match = ORDERED.exec(lines[index] ?? '');
    if (match === null) break;
    if (items.length === 0) startAt = Number(match[1]);
    items.push(parseInlines(match[2] ?? ''));
    index += 1;
  }
  return { items, next: index, startAt };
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
      const parsed = parseOrderedItems(lines, index);
      blocks.push({ type: 'orderedList', start: parsed.startAt, items: parsed.items });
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

function orderedMarker(start: number, index: number): string {
  return `${start + index}. `;
}

function plainBlock(block: MarkdownBlock): string {
  if (block.type === 'paragraph') return plainInlines(block.children);
  if (block.type === 'bulletList') {
    return block.items.map((item) => plainInlines(item)).join('\n');
  }
  return block.items
    .map((item, index) => `${orderedMarker(block.start, index)}${plainInlines(item)}`)
    .join('\n');
}

/** Readable text of a tree. Emphasis markers are removed; ordered lists keep their numbers. */
export function plainText(tree: MarkdownDocument): string {
  return tree.children.map((block) => plainBlock(block)).join('\n');
}

/** Cuts on Unicode code points so a surrogate pair (an emoji) is never split. */
function wordCut(text: string, maxChars: number): number {
  const points = Array.from(text);
  let end = maxChars;
  const next = points[end] ?? '';
  const previous = points[end - 1] ?? '';
  if (end < points.length && !/\s/.test(next) && !/\s/.test(previous)) {
    while (end > 0 && !/\s/.test(points[end - 1] ?? '')) end -= 1;
  }
  while (end > 0 && /\s/.test(points[end - 1] ?? '')) end -= 1;
  // A single word longer than the budget is cut inside the text node, which stays closed.
  return end === 0 ? maxChars : end;
}

function sliceText(text: string, rest: string): { piece: string; rest: string } {
  const textPoints = Array.from(text);
  const restPoints = Array.from(rest);
  let count = 0;
  while (
    count < textPoints.length &&
    count < restPoints.length &&
    textPoints[count] === restPoints[count]
  ) {
    count += 1;
  }
  return {
    piece: textPoints.slice(0, count).join(''),
    rest: restPoints.slice(count).join(''),
  };
}

function sliceInlines(nodes: MarkdownInline[], cursor: { rest: string }): MarkdownInline[] {
  const sliced: MarkdownInline[] = [];
  for (const node of nodes) {
    if (cursor.rest.length === 0) break;
    if (node.type === 'text') {
      const slicedText = sliceText(node.text, cursor.rest);
      cursor.rest = slicedText.rest;
      if (slicedText.piece.length > 0) sliced.push({ type: 'text', text: slicedText.piece });
      continue;
    }
    if (node.type === 'lineBreak') {
      if (!cursor.rest.startsWith('\n')) break;
      cursor.rest = cursor.rest.slice(1);
      sliced.push({ type: 'lineBreak' });
      continue;
    }
    const children = sliceInlines(node.children, cursor);
    if (children.length === 0) continue;
    if (node.type === 'bold') sliced.push({ type: 'bold', children });
    else if (node.type === 'italic') sliced.push({ type: 'italic', children });
    else sliced.push({ type: 'link', href: node.href, children });
  }
  return sliced;
}

function sliceBlock(block: MarkdownBlock, cursor: { rest: string }): MarkdownBlock | null {
  if (block.type === 'paragraph') {
    const children = sliceInlines(block.children, cursor);
    return children.length > 0 ? { type: 'paragraph', children } : null;
  }
  const items: MarkdownInline[][] = [];
  for (let index = 0; index < block.items.length; index += 1) {
    if (cursor.rest.length === 0) break;
    const saved = cursor.rest;
    if (index > 0) {
      if (!cursor.rest.startsWith('\n') || cursor.rest.length === 1) break;
      cursor.rest = cursor.rest.slice(1);
    }
    if (block.type === 'orderedList') {
      const marker = orderedMarker(block.start, index);
      if (!cursor.rest.startsWith(marker)) {
        cursor.rest = saved;
        break;
      }
      cursor.rest = cursor.rest.slice(marker.length);
    }
    items.push(sliceInlines(block.items[index] ?? [], cursor));
  }
  if (items.length === 0) return null;
  return block.type === 'bulletList'
    ? { type: 'bulletList', items }
    : { type: 'orderedList', start: block.start, items };
}

/**
 * `end` is a code-point count into `plainText(tree)`. The slice consumes that prefix,
 * including ordered-list numbers, so the plain text of the result is that prefix.
 */
function sliceDocument(tree: MarkdownDocument, end: number): MarkdownDocument {
  const cursor = { rest: Array.from(plainText(tree)).slice(0, end).join('') };
  const children: MarkdownBlock[] = [];
  for (let index = 0; index < tree.children.length; index += 1) {
    if (cursor.rest.length === 0) break;
    if (index > 0) {
      if (!cursor.rest.startsWith('\n') || cursor.rest.length === 1) break;
      cursor.rest = cursor.rest.slice(1);
    }
    const block = tree.children[index];
    if (block === undefined) break;
    const saved = cursor.rest;
    const sliced = sliceBlock(block, cursor);
    if (sliced === null) {
      cursor.rest = saved;
      break;
    }
    children.push(sliced);
  }
  return { type: 'document', children };
}

/**
 * A closed prefix of `tree` whose plain text ends on a word and is at most `maxChars`
 * Unicode code points. Ordered-list numbers count toward that budget. Cutting inside
 * bold, italic or a link keeps that node closed; it never leaves a marker open.
 */
export function excerpt(tree: MarkdownDocument, maxChars: number): MarkdownDocument {
  if (!Number.isFinite(maxChars) || maxChars <= 0) return { type: 'document', children: [] };
  const budget = Math.floor(maxChars);
  const full = plainText(tree);
  const points = Array.from(full);
  if (points.length <= budget) return tree;
  const end = wordCut(full, budget);
  if (end <= 0) return { type: 'document', children: [] };
  return sliceDocument(tree, end);
}
