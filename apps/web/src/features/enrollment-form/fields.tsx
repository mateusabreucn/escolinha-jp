import type { ComponentProps, ReactNode } from 'react';
import { Controller, get, useFormContext, type FieldPath } from 'react-hook-form';
import { Checkbox } from '@/components/ui/checkbox';
import { DateField } from '@/components/ui/date-field';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { cn } from '@/lib/utils';
import type { FormValues } from './form-values';

export type FieldName = FieldPath<FormValues>;

export function fieldId(name: string): string {
  return `field-${name.replace(/\./g, '-')}`;
}

/** The pt-BR message of the error at `name`, whether it sits on the field or on an array's root. */
export function useFieldError(name: string): string | undefined {
  const { formState } = useFormContext<FormValues>();
  const error: unknown = get(formState.errors, name);
  if (typeof error !== 'object' || error === null) return undefined;
  const { message, root } = error as { message?: unknown; root?: { message?: unknown } };
  if (typeof message === 'string') return message;
  return typeof root?.message === 'string' ? root.message : undefined;
}

interface ShellProps {
  name: string;
  label: string;
  hint?: string;
  children: (aria: {
    id: string;
    'aria-invalid': boolean;
    'aria-describedby'?: string;
  }) => ReactNode;
}

/** A visible label, the control, a hint and the error, linked with `aria-describedby`. */
function FieldShell({ name, label, hint, children }: ShellProps) {
  const id = fieldId(name);
  const error = useFieldError(name);
  const describedBy = [hint ? `${id}-hint` : null, error ? `${id}-error` : null]
    .filter(Boolean)
    .join(' ');
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <Label htmlFor={id}>{label}</Label>
      {children({
        id,
        'aria-invalid': error !== undefined,
        'aria-describedby': describedBy || undefined,
      })}
      {hint && (
        <p id={`${id}-hint`} className="text-sm text-muted-foreground">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} className="text-sm font-medium text-danger">
          {error}
        </p>
      )}
    </div>
  );
}

const CONTROL =
  'min-h-11 w-full rounded-md border border-border bg-background px-3 text-base focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary aria-invalid:border-danger';

interface TextFieldProps extends Pick<
  ComponentProps<'input'>,
  'type' | 'inputMode' | 'autoComplete' | 'maxLength'
> {
  name: FieldName;
  label: string;
  hint?: string;
  /** Formats the text as the user types (CPF, phone, CEP). */
  mask?: (value: string) => string;
  /** The form keeps a number (or nothing) instead of the text. */
  numeric?: boolean;
  multiline?: boolean;
}

function toNumber(text: string): number | undefined {
  const digits = text.replace(/\D/g, '');
  return digits === '' ? undefined : Number(digits);
}

export function TextField({
  name,
  label,
  hint,
  mask,
  numeric,
  multiline,
  ...input
}: TextFieldProps) {
  const { control } = useFormContext<FormValues>();
  return (
    <FieldShell name={name} label={label} hint={hint}>
      {(aria) => (
        <Controller
          control={control}
          name={name}
          render={({ field }) => {
            const stored: unknown = field.value;
            const value =
              typeof stored === 'string'
                ? stored
                : typeof stored === 'number'
                  ? String(stored)
                  : '';
            const change = (text: string) =>
              field.onChange(numeric ? toNumber(text) : mask ? mask(text) : text);
            return multiline ? (
              <textarea
                {...aria}
                ref={field.ref}
                name={field.name}
                value={value}
                rows={3}
                className={cn(CONTROL, 'py-2')}
                onChange={(event) => change(event.target.value)}
                onBlur={field.onBlur}
              />
            ) : (
              <Input
                {...aria}
                {...input}
                ref={field.ref}
                name={field.name}
                value={value}
                onChange={(event) => change(event.target.value)}
                onBlur={field.onBlur}
              />
            );
          }}
        />
      )}
    </FieldShell>
  );
}

interface DateTextFieldProps extends Pick<ComponentProps<'input'>, 'autoComplete'> {
  name: FieldName;
  label: string;
  hint?: string;
}

/** A date (`YYYY-MM-DD` in the form), typed as dd/mm/aaaa or picked from a calendar. */
export function DateTextField({ name, label, hint, ...input }: DateTextFieldProps) {
  const { control } = useFormContext<FormValues>();
  return (
    <FieldShell name={name} label={label} hint={hint}>
      {(aria) => (
        <Controller
          control={control}
          name={name}
          render={({ field }) => {
            const stored: unknown = field.value;
            return (
              <DateField
                {...aria}
                {...input}
                ref={field.ref}
                name={field.name}
                value={typeof stored === 'string' ? stored : ''}
                onChange={(event) => field.onChange(event.target.value)}
                onBlur={field.onBlur}
              />
            );
          }}
        />
      )}
    </FieldShell>
  );
}

export interface Option {
  value: string;
  label: string;
}

interface SelectFieldProps {
  name: FieldName;
  label: string;
  options: readonly Option[];
  hint?: string;
  /** The empty first option. */
  placeholder?: string;
  /** Stored value to the option's value, and back: for fields that are not plain strings. */
  toOption?: (stored: unknown) => string;
  fromOption?: (option: string) => unknown;
}

export function SelectField({
  name,
  label,
  options,
  hint,
  placeholder = 'Escolha',
  toOption = (stored) => (typeof stored === 'string' ? stored : ''),
  fromOption = (option) => (option === '' ? undefined : option),
}: SelectFieldProps) {
  const { control } = useFormContext<FormValues>();
  return (
    <FieldShell name={name} label={label} hint={hint}>
      {(aria) => (
        <Controller
          control={control}
          name={name}
          render={({ field }) => (
            <Select
              {...aria}
              ref={field.ref}
              name={field.name}
              value={toOption(field.value)}
              onChange={(event) => field.onChange(fromOption(event.target.value))}
              onBlur={field.onBlur}
            >
              <option value="">{placeholder}</option>
              {options.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </Select>
          )}
        />
      )}
    </FieldShell>
  );
}

interface CheckboxFieldProps {
  name: FieldName;
  label: ReactNode;
  hint?: string;
}

/** One checkbox with its text, in a row at least 44 px tall. Stores `true` or `false`. */
export function CheckboxField({ name, label, hint }: CheckboxFieldProps) {
  const { control } = useFormContext<FormValues>();
  const id = fieldId(name);
  const error = useFieldError(name);
  return (
    <div className="flex flex-col gap-1">
      <Controller
        control={control}
        name={name}
        render={({ field }) => (
          <label
            htmlFor={id}
            className="flex min-h-11 cursor-pointer items-start gap-3 rounded-md border border-border p-3 text-sm"
          >
            <Checkbox
              id={id}
              ref={field.ref}
              name={field.name}
              checked={field.value === true}
              aria-invalid={error !== undefined}
              aria-describedby={
                [hint ? `${id}-hint` : null, error ? `${id}-error` : null]
                  .filter(Boolean)
                  .join(' ') || undefined
              }
              className="mt-0.5"
              onCheckedChange={field.onChange}
              onBlur={field.onBlur}
            />
            <span>{label}</span>
          </label>
        )}
      />
      {hint && (
        <p id={`${id}-hint`} className="text-sm text-muted-foreground">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} className="text-sm font-medium text-danger">
          {error}
        </p>
      )}
    </div>
  );
}
