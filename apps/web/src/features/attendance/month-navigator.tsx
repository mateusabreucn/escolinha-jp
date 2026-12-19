import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { monthTitle, shiftMonth } from './month-labels';

/** The month on screen with the way to the previous and the next one, never past `current`. */
export function MonthNavigator({
  month,
  current,
  onChange,
}: {
  month: string;
  current: string;
  onChange: (month: string) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-2">
      <Button
        type="button"
        variant="secondary"
        aria-label="Mês anterior"
        className="min-w-11"
        onClick={() => onChange(shiftMonth(month, -1))}
      >
        <ChevronLeft aria-hidden className="size-5" />
      </Button>
      <h2 aria-live="polite" className="min-w-0 text-center text-lg font-semibold">
        {monthTitle(month)}
      </h2>
      <Button
        type="button"
        variant="secondary"
        aria-label="Próximo mês"
        className="min-w-11"
        disabled={month >= current}
        onClick={() => onChange(shiftMonth(month, 1))}
      >
        <ChevronRight aria-hidden className="size-5" />
      </Button>
    </div>
  );
}
