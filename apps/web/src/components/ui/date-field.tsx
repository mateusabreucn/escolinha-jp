import { CalendarDays } from 'lucide-react';
import {
  lazy,
  Suspense,
  useEffect,
  useId,
  useRef,
  useState,
  type ChangeEvent,
  type ComponentPropsWithoutRef,
  type FocusEvent,
  type Ref,
} from 'react';
import { todayInBrazil } from '@/lib/format-day';
import {
  fromLocalDate,
  isIsoDay,
  isoToText,
  maskDateText,
  textToIso,
  toLocalDate,
} from '@/lib/iso-date';
import { cn } from '@/lib/utils';
import { Input } from './input';
import { Popover, PopoverAnchor, PopoverContent, PopoverTrigger } from './popover';

/**
 * A date as `dd/mm/aaaa`: a text field with a mask and a calendar in a popover, replacing the
 * browser's own date input. It keeps the call-site API of that input: `value` /
 * `defaultValue` and `min` / `max` are plain `YYYY-MM-DD` strings (or empty), and `onChange`
 * receives `event.target.value` as `YYYY-MM-DD`, or an empty string while the text is unfinished
 * or not a real day. `id`, `name` and every `aria-*` behave as on an input, so a `<Label htmlFor>`
 * names it; `ref` points to the text field. With a `name` the ISO value is submitted by a hidden
 * input, as the native field would.
 *
 * A day that does not exist (31/02) or an unfinished date left behind shows the pt-BR error under
 * the field. Typed days outside `min` / `max` are handed over as typed (the form validates, as it
 * did with the native field); the calendar greys those days out.
 *
 * Not a native control, so React Hook Form's `register` cannot read it: use `useController` (see
 * `FormSelect` in `features/events/event-form.tsx`). Never `new Date(value)`: see `lib/iso-date`.
 */
export interface DateFieldProps extends Omit<
  ComponentPropsWithoutRef<'input'>,
  'type' | 'value' | 'defaultValue' | 'onChange' | 'min' | 'max' | 'inputMode' | 'maxLength'
> {
  value?: string;
  defaultValue?: string;
  min?: string;
  max?: string;
  onChange?: (event: ChangeEvent<HTMLInputElement>) => void;
  ref?: Ref<HTMLInputElement>;
}

export const INVALID_DATE = 'Data inválida. Use dd/mm/aaaa.';

/**
 * A day is 44 px below `md` (a touch target) and 36 px from `md`; the calendar and the year list
 * share it. With a large text on a phone it stops where the seven columns fill the screen: 8 px at
 * each side of the popover, its padding and its border.
 */
const CELL_SIZE = '[--cell-size:min(2.75rem,(100vw-18px-1.5rem)/7)] md:[--cell-size:2.25rem]';

// The calendar (react-day-picker and its pt-BR locale) is loaded when a field first shows its
// button, not with the page: most screens never open one.
const loadCalendar = () => import('./calendar').then((module) => ({ default: module.Calendar }));
const Calendar = lazy(loadCalendar);

const FIRST_YEAR = 1900;
const YEARS_AHEAD = 10;

/** What `onChange` receives: the part of a change event that the call sites read. */
function changeEvent(value: string, name: string | undefined, id: string | undefined) {
  const target = { value, name: name ?? '', id: id ?? '' };
  return {
    type: 'change',
    target,
    currentTarget: target,
    preventDefault: () => undefined,
    stopPropagation: () => undefined,
  } as unknown as ChangeEvent<HTMLInputElement>;
}

const yearOf = (iso: string) => Number(iso.slice(0, 4));
const startOfMonth = (year: number, month: number) => new Date(year, month, 1);

export function DateField({
  className,
  value,
  defaultValue,
  min,
  max,
  name,
  id,
  disabled,
  readOnly,
  onChange,
  onBlur,
  'aria-invalid': ariaInvalid,
  'aria-describedby': describedBy,
  ref,
  ...props
}: DateFieldProps) {
  const fallbackId = useId();
  const fieldId = id ?? fallbackId;
  const errorId = `${fieldId}-invalid`;

  const controlled = value !== undefined;
  const [inner, setInner] = useState(isIsoDay(defaultValue) ? defaultValue : '');
  const current = controlled ? (isIsoDay(value) ? value : '') : inner;

  // The text being typed. It follows `current` when the form changes the value from outside
  // (reset, setValue), and keeps unfinished text, which has no ISO value, while the user types.
  const [draft, setDraft] = useState(() => isoToText(current));
  const [seen, setSeen] = useState(current);
  if (current !== seen) {
    setSeen(current);
    if (current !== (textToIso(draft) ?? '')) setDraft(isoToText(current));
  }

  const [left, setLeft] = useState(false);
  const refused = draft !== '' && textToIso(draft) === null;
  const showError = refused && (draft.length === 10 || left);
  const invalid =
    showError || (ariaInvalid !== undefined && ariaInvalid !== false && ariaInvalid !== 'false');

  function change(event: ChangeEvent<HTMLInputElement>) {
    const text = maskDateText(event.target.value);
    setDraft(text);
    setLeft(false);
    const next = textToIso(text) ?? '';
    if (next === current) return;
    if (!controlled) setInner(next);
    onChange?.(changeEvent(next, name, id));
  }

  function choose(next: string) {
    setDraft(isoToText(next));
    setLeft(false);
    if (next === current) return;
    if (!controlled) setInner(next);
    onChange?.(changeEvent(next, name, id));
  }

  const [open, setOpen] = useState(false);
  const [view, setView] = useState<'days' | 'years'>('days');
  const [month, setMonth] = useState<Date>(new Date());

  const today = todayInBrazil();
  const firstYear = isIsoDay(min) ? yearOf(min) : FIRST_YEAR;
  const lastYear = isIsoDay(max) ? yearOf(max) : yearOf(today) + YEARS_AHEAD;
  const startMonth = isIsoDay(min)
    ? startOfMonth(yearOf(min), Number(min.slice(5, 7)) - 1)
    : startOfMonth(firstYear, 0);
  const endMonth = isIsoDay(max)
    ? startOfMonth(yearOf(max), Number(max.slice(5, 7)) - 1)
    : startOfMonth(lastYear, 11);

  function clamp(date: Date): Date {
    if (date < startMonth) return startMonth;
    if (date > endMonth) return endMonth;
    return date;
  }

  function onOpenChange(next: boolean) {
    if (next) {
      setView('days');
      setMonth(clamp(startOfMonth(...monthOf(current || today))));
    }
    setOpen(next);
  }

  function chooseYear(year: number) {
    setMonth(clamp(startOfMonth(year, month.getMonth())));
    setView('days');
  }

  const disabledDays = [
    ...(isIsoDay(min) ? [{ before: toLocalDate(min) }] : []),
    ...(isIsoDay(max) ? [{ after: toLocalDate(max) }] : []),
  ];

  const blocked = disabled || readOnly;

  return (
    <>
      <Popover open={open && !blocked} onOpenChange={onOpenChange}>
        <PopoverAnchor asChild>
          <div className="relative w-full">
            <Input
              {...props}
              ref={ref}
              id={fieldId}
              type="text"
              inputMode="numeric"
              maxLength={10}
              placeholder="dd/mm/aaaa"
              value={draft}
              disabled={disabled}
              readOnly={readOnly}
              aria-invalid={invalid || undefined}
              aria-describedby={
                [describedBy, showError ? errorId : undefined].filter(Boolean).join(' ') ||
                undefined
              }
              onChange={change}
              onBlur={(event: FocusEvent<HTMLInputElement>) => {
                setLeft(true);
                onBlur?.(event);
              }}
              className={cn('pr-11 aria-invalid:border-danger md:pr-9', className)}
            />
            <PopoverTrigger asChild>
              <button
                type="button"
                aria-label="Abrir calendário"
                aria-haspopup="dialog"
                onPointerEnter={() => void loadCalendar()}
                onFocus={() => void loadCalendar()}
                disabled={blocked}
                className={cn(
                  'absolute top-1/2 right-0 flex size-11 -translate-y-1/2 items-center justify-center rounded-md md:right-1 md:size-7',
                  'text-muted-foreground hover:bg-muted disabled:opacity-50 disabled:hover:bg-transparent',
                  'focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-ring',
                )}
              >
                <CalendarDays aria-hidden="true" className="size-5 md:size-4" />
              </button>
            </PopoverTrigger>
            {name && !disabled && <input type="hidden" name={name} value={current} />}
          </div>
        </PopoverAnchor>
        <PopoverContent
          aria-label="Calendário"
          // The calendar puts the focus on the right day itself.
          onOpenAutoFocus={(event) => event.preventDefault()}
          className={cn('w-fit p-3', CELL_SIZE)}
        >
          {view === 'days' ? (
            <Suspense
              fallback={
                <div className="h-[calc(var(--cell-size)*8)] w-[calc(var(--cell-size)*7)]" />
              }
            >
              <Calendar
                mode="single"
                required
                autoFocus
                selected={current ? toLocalDate(current) : undefined}
                onSelect={(date) => {
                  choose(fromLocalDate(date));
                  setOpen(false);
                }}
                month={month}
                onMonthChange={setMonth}
                startMonth={startMonth}
                endMonth={endMonth}
                disabled={disabledDays}
                onYearClick={() => setView('years')}
              />
            </Suspense>
          ) : (
            <YearList
              from={startMonth.getFullYear()}
              to={endMonth.getFullYear()}
              chosen={month.getFullYear()}
              onChoose={chooseYear}
            />
          )}
        </PopoverContent>
      </Popover>
      {showError && (
        <p id={errorId} className="text-sm font-medium text-danger">
          {INVALID_DATE}
        </p>
      )}
    </>
  );
}

function monthOf(iso: string): [number, number] {
  return [yearOf(iso), Number(iso.slice(5, 7)) - 1];
}

/** The years a calendar can show, as a grid of buttons that scrolls; the chosen one is first in focus. */
function YearList({
  from,
  to,
  chosen,
  onChoose,
}: {
  from: number;
  to: number;
  chosen: number;
  onChoose: (year: number) => void;
}) {
  const current = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    current.current?.focus();
    current.current?.scrollIntoView({ block: 'center' });
  }, []);

  const years = Array.from({ length: to - from + 1 }, (_, index) => from + index);
  return (
    <div className="grid max-h-72 w-[calc(var(--cell-size)*7)] grid-cols-4 gap-1 overflow-y-auto">
      {years.map((year) => (
        <button
          key={year}
          ref={year === chosen ? current : undefined}
          type="button"
          aria-pressed={year === chosen}
          onClick={() => onChoose(year)}
          className={cn(
            'flex min-h-11 items-center justify-center rounded-md text-base md:min-h-9 md:text-sm',
            year === chosen
              ? 'bg-primary font-semibold text-primary-foreground'
              : 'text-foreground hover:bg-muted',
          )}
        >
          {year}
        </button>
      ))}
    </div>
  );
}
