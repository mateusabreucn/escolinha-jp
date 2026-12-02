import type { Assignment } from '@escolinha/api-client';
import { GroupSwatch } from '@/features/groups/ui-parts';
import { targetName } from './assignment-labels';

/** Who a scheduled training is for: the group with its colour, or one athlete. */
export function TargetLabel({ target }: { target: Assignment['target'] }) {
  return (
    <span className="flex min-w-0 flex-wrap items-center gap-x-2">
      <span className="flex min-w-0 items-center gap-2">
        {target.kind === 'group' && <GroupSwatch color={target.group.color} />}
        <span className="min-w-0 break-words font-medium">{targetName(target)}</span>
      </span>
      {target.kind === 'athlete' && <span className="text-muted-foreground">Individual</span>}
    </span>
  );
}
