import { useEffect, useRef, type ReactNode } from 'react';
import { cn } from '@/lib/utils';

export interface Tab<Id extends string = string> {
  id: Id;
  label: string;
  /** Shown after the label, such as a count of what is new. */
  badge?: ReactNode;
}

interface TabBarProps<Id extends string> {
  /** Names the list of tabs for assistive technology ("Seções do perfil"). */
  label: string;
  tabs: readonly Tab<Id>[];
  current: Id | undefined;
  onSelect: (id: Id) => void;
  /** The tabs are `<prefix>-tab-<id>` and their panels `<prefix>-panel-<id>`. */
  prefix: string;
}

/**
 * The tabs of a page, in its `toolbar`. On a phone the bar runs from edge to edge and scrolls
 * sideways: each tab is as wide as its label, wider when they all fit. The active tab (the one a
 * `?aba=` link opened) is brought into view instead of staying off screen. From `md` the first
 * label starts under the title.
 */
export function TabBar<Id extends string>({
  label,
  tabs,
  current,
  onSelect,
  prefix,
}: TabBarProps<Id>) {
  const active = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    active.current?.scrollIntoView({ block: 'nearest', inline: 'center' });
  }, [current]);

  return (
    <div
      role="tablist"
      aria-label={label}
      className="-mx-4 flex max-w-[100vw] overflow-x-auto border-b border-border px-4 md:mx-0 md:max-w-full md:gap-5 md:border-0 md:px-0"
    >
      {tabs.map((tab) => {
        const selected = current === tab.id;
        return (
          <button
            key={tab.id}
            ref={selected ? active : undefined}
            type="button"
            role="tab"
            id={`${prefix}-tab-${tab.id}`}
            aria-selected={selected}
            aria-controls={`${prefix}-panel-${tab.id}`}
            className={cn(
              'min-h-11 min-w-20 shrink-0 grow basis-auto whitespace-nowrap border-b-2 px-3 text-sm font-medium md:min-h-control md:min-w-0 md:grow-0 md:px-0',
              'focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring',
              selected
                ? 'border-link text-link'
                : 'border-transparent text-muted-foreground hover:text-foreground',
            )}
            onClick={() => onSelect(tab.id)}
          >
            {tab.label}
            {tab.badge}
          </button>
        );
      })}
    </div>
  );
}
