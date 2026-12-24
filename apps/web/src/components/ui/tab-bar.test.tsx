import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { TabBar } from './tab-bar';

describe('TabBar', () => {
  it('lets each tab keep the width of its label on a phone: the bar scrolls, no tab shrinks', () => {
    render(
      <TabBar
        label="Seções do estoque"
        prefix="stock"
        tabs={[
          { id: 'items', label: 'Itens' },
          { id: 'low', label: 'Estoque baixo' },
        ]}
        current="items"
        onSelect={() => undefined}
      />,
    );
    for (const tab of screen.getAllByRole('tab')) {
      // `flex-1` would give every tab the same width, narrower than a long label with its padding.
      expect(tab).toHaveClass('shrink-0', 'grow', 'basis-auto', 'whitespace-nowrap');
      expect(tab).not.toHaveClass('flex-1');
    }
    expect(screen.getByRole('tablist')).toHaveClass('overflow-x-auto');
  });
});
