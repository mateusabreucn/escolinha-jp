import type { RecordMark } from '@escolinha/api-client';
import { formatWind, timingMethodLabels, type Measurement } from '@escolinha/shared';
import { Badge } from '@/features/groups/ui-parts';
import { formatDay } from '@/lib/format-day';
import { sourceLabel } from './labels';

/**
 * What every mark shows besides its value (M7-D23, D24): date, origin, "Manual" for a hand time
 * and the wind as plain data, never with a warning.
 */
export function MarkDetails({ mark, measurement }: { mark: RecordMark; measurement: Measurement }) {
  return (
    <div className="flex flex-col items-start gap-1 text-sm text-muted-foreground">
      <p className="break-words">{sourceLabel(mark)}</p>
      <p>
        {formatDay(mark.date)}
        {mark.wind !== null && ` · Vento: ${formatWind(mark.wind)}`}
      </p>
      <div className="flex flex-wrap gap-1">
        {measurement === 'time' && mark.timing === 'manual' && (
          <Badge>{timingMethodLabels.manual}</Badge>
        )}
        {mark.corrected && <Badge>Corrigida pela equipe</Badge>}
      </div>
    </div>
  );
}
