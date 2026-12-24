import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(join(import.meta.dirname, 'index.css'), 'utf8');

describe('index.css', () => {
  it('imports the panel-only token mapping', () => {
    expect(css).toContain('@escolinha/design-tokens/panel.css');
  });

  it('gives every enabled button a pointer and every disabled control the not-allowed cursor', () => {
    expect(css).toMatch(/button:not\(:disabled\)[^{]*{[^}]*cursor:\s*pointer/);
    expect(css).toMatch(/:disabled[^{]*{[^}]*cursor:\s*not-allowed/);
  });

  it('draws the focus ring from the tokens', () => {
    expect(css).toMatch(
      /:focus-visible\s*{[^}]*var\(--focus-ring-width\)[^}]*var\(--focus-ring-offset\)/,
    );
  });

  it('sets the control text to 16 px on phones and 14 px from md', () => {
    expect(css).toMatch(/font-size:\s*var\(--panel-text-base\)/);
    expect(css).toMatch(
      /@media[^{]*min-width:\s*48rem[^{]*{[\s\S]*font-size:\s*var\(--panel-text-sm\)/,
    );
  });

  it("hides the browser's own clear icon of search fields", () => {
    expect(css).toMatch(
      /input\[type=['"]search['"]\]::-webkit-search-cancel-button[^{]*{[^}]*display:\s*none/,
    );
    expect(css).toMatch(/input\[type=['"]search['"]\]::-webkit-search-decoration/);
  });

  it('draws every lucide icon with one 1.75 stroke', () => {
    expect(css).toMatch(/\.lucide\s*{[^}]*stroke-width:\s*1\.75/);
  });

  it('shows a list as a table from md, and as cards when a large text leaves no room for one', () => {
    expect(css).toMatch(
      /@custom-variant as-table \{\s*@media \(width >= 48rem\) \{\s*:root:not\(\[data-large-text\]\) &[^@]*@slot;\s*\}\s*@container main \(width >= 48rem\)/,
    );
  });

  it('cuts the text of a cell only while the text is not large', () => {
    expect(css).toMatch(
      /@custom-variant cut-cells \{\s*@media \(width >= 48rem\) \{\s*:root:not\(\[data-large-text\]\) &/,
    );
  });

  it('removes the toast slide and fade when the user prefers reduced motion', () => {
    expect(css).toMatch(
      /@media\s*\(prefers-reduced-motion:\s*reduce\)\s*{[^@]*\[data-sonner-toast\][^}]*transition:\s*none/,
    );
  });

  it('puts the toasts above the tab bar only while the shell flags it', () => {
    expect(css).toMatch(
      /:root\[data-tab-bar\]\s*{[^}]*--toast-bottom-mobile:\s*calc\(72px \+ env\(safe-area-inset-bottom/,
    );
    expect(css).toMatch(
      /@media[^{]*max-width:\s*47\.9375rem[^{]*{[\s\S]*:root\[data-tab-bar\]\s*{[^}]*--toast-bottom:\s*calc\(72px \+ env\(safe-area-inset-bottom/,
    );
  });
});
