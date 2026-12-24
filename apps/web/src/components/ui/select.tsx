import * as SelectPrimitive from '@radix-ui/react-select';
import { Check, ChevronDown } from 'lucide-react';
import {
  Children,
  Fragment,
  isValidElement,
  useState,
  type ChangeEvent,
  type ComponentPropsWithoutRef,
  type ReactElement,
  type ReactNode,
  type Ref,
  type SyntheticEvent,
} from 'react';
import { cn } from '@/lib/utils';
import { useOverlayContainer } from './overlay-container';

/**
 * shadcn/ui `select` (CLI 4.24.1) on Radix, restyled with the panel tokens and wrapped so it keeps
 * the call-site API of the native `<select>` it replaces: `<option>` and `<optgroup>` children,
 * `value` / `defaultValue`, and an `onChange` that receives `event.target.value` (an empty string
 * for the empty option). `id` and every `aria-*` go to the field, so a `<Label htmlFor>` names it.
 *
 * Closed: 44 px high below `md`, 36 px from `md`, 12 px of padding on both sides, the text
 * centred by the height, a chevron inside the padding. Open: a popover under the field, as wide as
 * the field, flipping above when there is no room, with the chosen option checked.
 *
 * Differences from a native select, on purpose: no `multiple`, no `required` (the forms validate
 * with their own schema), and `ref` points to the field button, so a form library can focus it.
 * With a `name` the value is submitted by a hidden input, as a native select would.
 */
export interface SelectProps extends Omit<
  ComponentPropsWithoutRef<'button'>,
  'value' | 'defaultValue' | 'onChange' | 'children' | 'name'
> {
  value?: string | number;
  defaultValue?: string | number;
  name?: string;
  onChange?: (event: ChangeEvent<HTMLSelectElement>) => void;
  /** `<option>` and `<optgroup>` elements, as for a native select (fragments and arrays are fine). */
  children?: ReactNode;
  ref?: Ref<HTMLButtonElement>;
}

interface ParsedOption {
  value: string;
  label: ReactNode;
  disabled: boolean;
}

type Entry =
  | { kind: 'option'; option: ParsedOption }
  | { kind: 'group'; label: string; options: ParsedOption[] };

/** Radix does not accept an empty item value (it means "no selection"), so the empty option gets this. */
const EMPTY = '__empty__';

function textOf(node: ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join('');
  if (isValidElement<{ children?: ReactNode }>(node)) return textOf(node.props.children);
  return '';
}

function parseOption(element: ReactElement<ComponentPropsWithoutRef<'option'>>): ParsedOption {
  const { value, disabled, children } = element.props;
  return {
    value: value === undefined ? textOf(children) : String(value),
    label: children,
    disabled: Boolean(disabled),
  };
}

function parseChildren(children: ReactNode): Entry[] {
  const entries: Entry[] = [];
  Children.forEach(children, (child) => {
    if (!isValidElement<{ children?: ReactNode }>(child)) return;
    if (child.type === Fragment) {
      entries.push(...parseChildren(child.props.children));
    } else if (child.type === 'option') {
      entries.push({
        kind: 'option',
        option: parseOption(child as ReactElement<ComponentPropsWithoutRef<'option'>>),
      });
    } else if (child.type === 'optgroup') {
      const { label } = child.props as ComponentPropsWithoutRef<'optgroup'>;
      const options = parseChildren(child.props.children).flatMap((entry) =>
        entry.kind === 'option' ? [entry.option] : [],
      );
      entries.push({ kind: 'group', label: label ?? '', options });
    } else {
      throw new Error('Select children must be <option> or <optgroup> elements.');
    }
  });
  return entries;
}

/** What `onChange` receives: the part of a change event that the call sites read. */
function changeEvent(
  value: string,
  name: string | undefined,
  id: string | undefined,
): ChangeEvent<HTMLSelectElement> {
  const target = { value, name: name ?? '', id: id ?? '' };
  return {
    type: 'change',
    target,
    currentTarget: target,
    preventDefault: () => undefined,
    stopPropagation: () => undefined,
  } as unknown as ChangeEvent<HTMLSelectElement>;
}

/**
 * A field inside `<fieldset disabled>` is disabled by the browser, but Radix only knows its own
 * `disabled` prop. Cancel the events that would open the list, so it behaves like a native select.
 */
function unlessDisabled<E extends SyntheticEvent<HTMLButtonElement>>(handler?: (event: E) => void) {
  return (event: E) => {
    if (event.currentTarget.matches(':disabled')) event.preventDefault();
    else handler?.(event);
  };
}

const optionClasses = [
  'relative flex min-h-11 w-full cursor-pointer select-none items-center py-1.5 pr-9 pl-3 text-base text-foreground outline-none md:min-h-8 md:text-sm',
  'data-highlighted:bg-muted data-[state=checked]:font-medium',
  'data-disabled:cursor-not-allowed data-disabled:opacity-50',
];

function Option({ option }: { option: ParsedOption }) {
  return (
    <SelectPrimitive.Item
      data-slot="select-item"
      data-value={option.value}
      value={option.value === '' ? EMPTY : option.value}
      disabled={option.disabled}
      className={cn(optionClasses)}
    >
      <SelectPrimitive.ItemText>{option.label}</SelectPrimitive.ItemText>
      <SelectPrimitive.ItemIndicator className="absolute right-3 flex items-center justify-center text-link">
        <Check aria-hidden="true" className="size-4" />
      </SelectPrimitive.ItemIndicator>
    </SelectPrimitive.Item>
  );
}

export function Select({
  className,
  children,
  value,
  defaultValue,
  name,
  id,
  disabled,
  onChange,
  onBlur,
  onPointerDown,
  onClick,
  onKeyDown,
  ref,
  ...props
}: SelectProps) {
  const container = useOverlayContainer();
  const [inner, setInner] = useState(defaultValue === undefined ? '' : String(defaultValue));
  const current = value === undefined ? inner : String(value);

  const entries = parseChildren(children);
  const options = entries.flatMap((entry) =>
    entry.kind === 'option' ? [entry.option] : entry.options,
  );
  const selected = options.find((option) => option.value === current);
  // Without an option for the empty string Radix shows no selection, which is what we want.
  const radixValue = !selected ? '' : current === '' ? EMPTY : current;

  function choose(next: string) {
    const nextValue = next === EMPTY ? '' : next;
    setInner(nextValue);
    onChange?.(changeEvent(nextValue, name, id));
  }

  return (
    <SelectPrimitive.Root value={radixValue} onValueChange={choose} disabled={disabled}>
      <SelectPrimitive.Trigger
        data-slot="select-trigger"
        ref={ref}
        id={id}
        value={current}
        onBlur={onBlur}
        onPointerDown={unlessDisabled(onPointerDown)}
        onClick={unlessDisabled(onClick)}
        onKeyDown={unlessDisabled(onKeyDown)}
        className={cn(
          'flex min-h-11 w-full items-center justify-between gap-2 rounded-md border border-border bg-background px-3 text-left text-base text-foreground md:min-h-control md:text-sm',
          // Radix's own wrapper around the value: without this the text runs over the arrow.
          '[&>span:first-child]:min-w-0',
          'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
          'disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-danger',
          className,
        )}
        {...props}
      >
        <SelectPrimitive.Value>
          <span className="block truncate large-text:whitespace-normal">{selected?.label}</span>
        </SelectPrimitive.Value>
        <SelectPrimitive.Icon asChild>
          <ChevronDown aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
        </SelectPrimitive.Icon>
      </SelectPrimitive.Trigger>
      {name && !disabled && <input type="hidden" name={name} value={current} />}
      <SelectPrimitive.Portal container={container}>
        <SelectPrimitive.Content
          data-slot="select-content"
          position="popper"
          sideOffset={4}
          // The dialog (or the page) must not also react to the Escape that closes the list.
          onEscapeKeyDown={(event) => event.stopPropagation()}
          className="z-50 max-h-(--radix-select-content-available-height) max-w-(--radix-select-content-available-width) min-w-(--radix-select-trigger-width) overflow-hidden rounded-md border border-border surface-raised text-foreground shadow-md"
        >
          <SelectPrimitive.Viewport className="max-h-72 w-full min-w-(--radix-select-trigger-width) overflow-y-auto">
            {entries.map((entry, index) =>
              entry.kind === 'option' ? (
                <Option key={`${entry.option.value}-${index}`} option={entry.option} />
              ) : (
                <SelectPrimitive.Group key={`${entry.label}-${index}`}>
                  <SelectPrimitive.Label className="px-3 pt-2 pb-1 text-xs font-medium text-muted-foreground">
                    {entry.label}
                  </SelectPrimitive.Label>
                  {entry.options.map((option, optionIndex) => (
                    <Option key={`${option.value}-${optionIndex}`} option={option} />
                  ))}
                </SelectPrimitive.Group>
              ),
            )}
          </SelectPrimitive.Viewport>
        </SelectPrimitive.Content>
      </SelectPrimitive.Portal>
    </SelectPrimitive.Root>
  );
}
