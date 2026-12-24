import { describe, expect, it } from 'vitest';
import { cn } from './utils';

describe('cn', () => {
  it('lets a later size win over the control heights of the panel, and the other way round', () => {
    expect(cn('md:min-h-control', 'md:min-h-11')).toBe('md:min-h-11');
    expect(cn('md:min-h-control-sm md:min-w-control', 'md:min-h-[44px] md:min-w-11')).toBe(
      'md:min-h-[44px] md:min-w-11',
    );
    expect(cn('md:min-h-11', 'md:min-h-control')).toBe('md:min-h-control');
  });
});
