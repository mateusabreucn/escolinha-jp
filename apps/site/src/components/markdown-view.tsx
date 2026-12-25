import type { MarkdownBlock, MarkdownDocument, MarkdownInline } from '@escolinha/shared';
import { Fragment, type ReactNode } from 'react';

export interface MarkdownViewProps {
  tree: MarkdownDocument | null | undefined;
  /** Must set the type size (`text-base` for running text). */
  className?: string;
}

function parseSafeHttpUrl(href: string): URL | null {
  try {
    const parsed = new URL(href);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed : null;
  } catch {
    return null;
  }
}

function inlineText(nodes: readonly MarkdownInline[]): string {
  let out = '';
  for (const node of nodes) {
    if (node.type === 'text') out += node.text;
    else if (node.type === 'lineBreak') out += '\n';
    else out += inlineText(node.children);
  }
  return out;
}

function mismatchedHost(children: readonly MarkdownInline[], targetUrl: URL): string | null {
  const label = inlineText(children).trim();
  if (!/^(https?:\/\/|www\.)/i.test(label)) return null;
  const candidate = label.split(/\s/, 1)[0] ?? '';
  const withScheme = /^www\./i.test(candidate) ? `https://${candidate}` : candidate;
  try {
    return new URL(withScheme).host === targetUrl.host ? null : targetUrl.host;
  } catch {
    return targetUrl.host;
  }
}

function renderInlines(nodes: readonly MarkdownInline[], keyPrefix: string): ReactNode[] {
  return nodes.map((node, index) => {
    const key = `${keyPrefix}-${index}`;
    switch (node.type) {
      case 'text':
        return <Fragment key={key}>{node.text}</Fragment>;
      case 'lineBreak':
        return <br key={key} />;
      case 'bold':
        return (
          <strong key={key} className="font-semibold text-foreground">
            {renderInlines(node.children, key)}
          </strong>
        );
      case 'italic':
        return <em key={key}>{renderInlines(node.children, key)}</em>;
      case 'link': {
        const content = renderInlines(node.children, key);
        const targetUrl = parseSafeHttpUrl(node.href);
        if (targetUrl === null) {
          return <Fragment key={key}>{content}</Fragment>;
        }
        const disclosedHost = mismatchedHost(node.children, targetUrl);
        return (
          <a
            key={key}
            href={node.href}
            target="_blank"
            rel="noopener noreferrer nofollow"
            className="text-primary underline underline-offset-4 hover:opacity-80 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            {content}
            {disclosedHost !== null ? ` (${disclosedHost})` : null}
          </a>
        );
      }
    }
  });
}

function renderBlock(block: MarkdownBlock, index: number): ReactNode {
  const key = `b-${index}`;
  switch (block.type) {
    case 'paragraph':
      return (
        <p key={key} className="leading-relaxed [overflow-wrap:anywhere]">
          {renderInlines(block.children, key)}
        </p>
      );
    case 'bulletList':
      return (
        <ul key={key} className="list-disc space-y-1.5 pl-5 leading-relaxed">
          {block.items.map((item, itemIndex) => (
            <li key={`${key}-li-${itemIndex}`} className="[overflow-wrap:anywhere]">
              {renderInlines(item, `${key}-li-${itemIndex}`)}
            </li>
          ))}
        </ul>
      );
    case 'orderedList':
      return (
        <ol
          key={key}
          start={block.start !== 1 ? block.start : undefined}
          className="list-decimal space-y-1.5 pl-5 leading-relaxed"
        >
          {block.items.map((item, itemIndex) => (
            <li key={`${key}-li-${itemIndex}`} className="[overflow-wrap:anywhere]">
              {renderInlines(item, `${key}-li-${itemIndex}`)}
            </li>
          ))}
        </ol>
      );
  }
}

/**
 * Renders the limited Markdown tree (M8-D5) strictly as React elements, never `dangerouslySetInnerHTML`.
 */
export function MarkdownView({ tree, className = 'text-base' }: MarkdownViewProps) {
  if (!tree || tree.children.length === 0) return null;

  return (
    <div className={`space-y-4 text-foreground ${className}`}>
      {tree.children.map((block, index) => renderBlock(block, index))}
    </div>
  );
}
