import { useEffect, useRef, type ReactNode } from 'react';
import { cn } from '@/lib/utils';

export interface ProfileTab {
  id: string;
  label: string;
  /** Shown after the label, such as a count of what is new. */
  badge?: ReactNode;
}

/**
 * The tab bar of the athlete profile. On a phone the bar scrolls sideways, so the active tab (the
 * one a `?aba=` link opened) is brought into view instead of staying off screen.
 */
export function ProfileTabBar({
  tabs,
  currentId,
  onSelect,
}: {
  tabs: readonly ProfileTab[];
  currentId: string | undefined;
  onSelect: (id: string) => void;
}) {
  const active = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    active.current?.scrollIntoView({ block: 'nearest', inline: 'center' });
  }, [currentId]);

  return (
    <div
      role="tablist"
      aria-label="Seções do perfil"
      className="-mx-4 flex overflow-x-auto border-b border-border px-4"
    >
      {tabs.map((tab) => {
        const selected = currentId === tab.id;
        return (
          <button
            key={tab.id}
            ref={selected ? active : undefined}
            type="button"
            role="tab"
            id={`athlete-tab-${tab.id}`}
            aria-selected={selected}
            aria-controls={`athlete-panel-${tab.id}`}
            className={cn(
              'min-h-11 min-w-24 flex-1 whitespace-nowrap border-b-2 px-4 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-primary',
              selected
                ? 'border-primary text-primary'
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
