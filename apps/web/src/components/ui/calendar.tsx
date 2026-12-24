import { ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react';
import { createContext, useContext, useEffect, useRef, type ComponentProps } from 'react';
import { DayPicker, type DayButtonProps, type MonthCaptionProps } from 'react-day-picker';
import { ptBR } from 'react-day-picker/locale';
import { cn } from '@/lib/utils';

/**
 * shadcn/ui `calendar` (CLI 4.24.1) on react-day-picker 9, restyled with the panel tokens and set
 * to Brazilian Portuguese: the week starts on Sunday, and the labels read in pt-BR.
 *
 * A day is a square of `--cell-size`, which the caller sets (`DateField`: 44 px below `md`, a touch
 * target, and 36 px from `md`). Colours:
 * the chosen day is Azul JP with white text, today is Amarelo JP with indigo text (never yellow
 * text), a day under the pointer is `muted`, days of the neighbour months and disabled days are
 * dimmed. Today and the chosen day are also bold, so the colour is not alone. The title is the
 * month and a year button: `onYearClick` lets the caller swap the grid for a list of years.
 */
const longDate = (date: Date) =>
  date.toLocaleDateString('pt-BR', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });

export const calendarLabels = {
  labelNav: () => 'Navegação do calendário',
  labelPrevious: () => 'Mês anterior',
  labelNext: () => 'Mês seguinte',
  labelGrid: (date: Date) => date.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' }),
  labelWeekday: (date: Date) => date.toLocaleDateString('pt-BR', { weekday: 'long' }),
  labelDayButton: (date: Date, modifiers: { today?: boolean; selected?: boolean }) =>
    `${modifiers.today ? 'hoje, ' : ''}${longDate(date)}${modifiers.selected ? ', selecionado' : ''}`,
  labelGridcell: (date: Date, modifiers?: { today?: boolean }) =>
    `${modifiers?.today ? 'hoje, ' : ''}${longDate(date)}`,
};

const navButton =
  'absolute top-0 flex size-(--cell-size) items-center justify-center rounded-md text-foreground hover:bg-muted aria-disabled:opacity-40 aria-disabled:hover:bg-transparent';

const WEEKDAYS = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];

const YearContext = createContext<(() => void) | undefined>(undefined);

function MonthCaption({ calendarMonth, className, style }: MonthCaptionProps) {
  const onYearClick = useContext(YearContext);
  const month = calendarMonth.date.toLocaleDateString('pt-BR', { month: 'long' });
  const year = calendarMonth.date.getFullYear();
  return (
    <div className={className} style={style}>
      <span role="status" aria-live="polite" className="capitalize">
        {month}
      </span>
      {onYearClick ? (
        <button
          type="button"
          aria-label={`Escolher o ano, ${year}`}
          onClick={onYearClick}
          className="flex min-h-9 items-center gap-1 rounded-md px-2 hover:bg-muted"
        >
          {year}
          <ChevronDown aria-hidden="true" className="size-4 text-muted-foreground" />
        </button>
      ) : (
        <span>{year}</span>
      )}
    </div>
  );
}

function CalendarDayButton({ day, modifiers, className, ...props }: DayButtonProps) {
  void day; // not a DOM attribute: keep it out of the button's props
  const ref = useRef<HTMLButtonElement>(null);
  // react-day-picker marks the day that should have the focus; the button has to take it.
  useEffect(() => {
    if (modifiers.focused) ref.current?.focus();
  }, [modifiers.focused]);

  return (
    <button
      ref={ref}
      type="button"
      className={cn(
        'flex size-(--cell-size) items-center justify-center rounded-md text-base text-foreground hover:bg-muted md:text-sm',
        'focus-visible:relative focus-visible:z-10',
        modifiers.outside && 'text-muted-foreground',
        modifiers.today && 'bg-accent font-semibold text-accent-foreground hover:bg-accent',
        modifiers.selected && 'bg-primary font-semibold text-primary-foreground hover:bg-primary',
        modifiers.disabled && 'opacity-40 hover:bg-transparent',
        className,
      )}
      {...props}
    />
  );
}

export type CalendarProps = ComponentProps<typeof DayPicker> & {
  /** Shows a year button in the title and calls this when it is pressed. */
  onYearClick?: () => void;
};

export function Calendar({ className, classNames, onYearClick, ...props }: CalendarProps) {
  return (
    <YearContext.Provider value={onYearClick}>
      <DayPicker
        data-slot="calendar"
        locale={ptBR}
        weekStartsOn={0}
        labels={calendarLabels}
        formatters={{ formatWeekdayName: (date) => WEEKDAYS[date.getDay()] ?? '' }}
        showOutsideDays
        className={cn('w-fit', className)}
        classNames={{
          months: 'flex',
          month: 'relative flex flex-col gap-1',
          button_previous: cn(navButton, 'left-0'),
          button_next: cn(navButton, 'right-0'),
          month_caption:
            // The arrows stand partly in the padding of the popover: the caption clears only the rest.
            'flex h-(--cell-size) items-center justify-center gap-1 px-[calc(var(--cell-size)-0.75rem)] text-base font-medium md:text-sm',
          month_grid: 'border-collapse',
          weekdays: 'flex',
          weekday:
            'flex h-8 w-(--cell-size) items-center justify-center text-xs font-medium text-muted-foreground',
          week: 'flex',
          day: 'size-(--cell-size) p-0 text-center',
          day_button: '',
          hidden: 'invisible',
          ...classNames,
        }}
        components={{
          MonthCaption,
          DayButton: CalendarDayButton,
          Chevron: ({ orientation, className: chevron }) =>
            orientation === 'left' ? (
              <ChevronLeft aria-hidden="true" className={cn('size-4', chevron)} />
            ) : orientation === 'right' ? (
              <ChevronRight aria-hidden="true" className={cn('size-4', chevron)} />
            ) : (
              <ChevronDown aria-hidden="true" className={cn('size-4', chevron)} />
            ),
        }}
        {...props}
      />
    </YearContext.Provider>
  );
}
