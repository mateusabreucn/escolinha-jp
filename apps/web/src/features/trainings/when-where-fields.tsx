import { getApiCatalogsLocationsOptions, type Assignment } from '@escolinha/api-client';
import { useQuery } from '@tanstack/react-query';
import { useId } from 'react';
import { DateField } from '@/components/ui/date-field';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { DATE_REQUIRED, END_BEFORE_START } from './assignment-labels';
import { FormField } from './form-parts';

/** The date, times and place of a scheduled training as the form holds them: '' means empty. */
export interface WhenWhere {
  date: string;
  startTime: string;
  endTime: string;
  locationId: string;
}

export interface WhenWhereErrors {
  date?: string | undefined;
  endTime?: string | undefined;
}

export function whenWhereOf(assignment: Assignment, date = assignment.date): WhenWhere {
  return {
    date,
    startTime: assignment.startTime ?? '',
    endTime: assignment.endTime ?? '',
    locationId: assignment.location?.id ?? '',
  };
}

export function whenWhereErrors({ date, startTime, endTime }: WhenWhere): WhenWhereErrors {
  return {
    ...(date === '' && { date: DATE_REQUIRED }),
    ...(startTime !== '' &&
      endTime !== '' &&
      endTime <= startTime && { endTime: END_BEFORE_START }),
  };
}

/** The active locations of the catalog; the API refuses any other on a new date. */
export function useActiveLocations() {
  const query = useQuery({ ...getApiCatalogsLocationsOptions(), retry: false });
  return { query, active: (query.data ?? []).filter((location) => location.active) };
}

/**
 * Date, start and end time and location. `current` is the place the scheduled training already
 * has: it stays selectable even after it left the catalog's active list.
 */
export function WhenWhereFields({
  value,
  errors,
  locations,
  current = null,
  locationHint,
  onChange,
}: {
  value: WhenWhere;
  errors: WhenWhereErrors;
  locations: ReturnType<typeof useActiveLocations>;
  current?: Assignment['location'];
  locationHint?: string | undefined;
  onChange: (patch: Partial<WhenWhere>) => void;
}) {
  const id = useId();
  const { query, active } = locations;
  const keepsCurrent = current !== null && !active.some((location) => location.id === current.id);

  return (
    <>
      <FormField id={`${id}-date`} label="Data" error={errors.date}>
        {(describedBy) => (
          <DateField
            id={`${id}-date`}
            aria-invalid={errors.date ? true : undefined}
            aria-describedby={describedBy}
            value={value.date}
            onChange={(event) => onChange({ date: event.target.value })}
          />
        )}
      </FormField>
      <div className="grid grid-cols-2 items-start gap-3 large-text:grid-cols-1">
        <FormField id={`${id}-start`} label="Início (opcional)">
          {(describedBy) => (
            <Input
              id={`${id}-start`}
              type="time"
              aria-describedby={describedBy}
              value={value.startTime}
              onChange={(event) => onChange({ startTime: event.target.value })}
            />
          )}
        </FormField>
        <FormField id={`${id}-end`} label="Término (opcional)" error={errors.endTime}>
          {(describedBy) => (
            <Input
              id={`${id}-end`}
              type="time"
              aria-invalid={errors.endTime ? true : undefined}
              aria-describedby={describedBy}
              value={value.endTime}
              onChange={(event) => onChange({ endTime: event.target.value })}
            />
          )}
        </FormField>
      </div>
      <FormField
        id={`${id}-location`}
        label="Local (opcional)"
        hint={locationHint}
        error={query.isError ? 'Não foi possível carregar os locais.' : undefined}
      >
        {(describedBy) => (
          <Select
            id={`${id}-location`}
            aria-describedby={describedBy}
            value={value.locationId}
            onChange={(event) => onChange({ locationId: event.target.value })}
          >
            <option value="">Sem local</option>
            {keepsCurrent && (
              <option value={current.id}>
                {query.isSuccess ? `${current.name} (desativado)` : current.name}
              </option>
            )}
            {active.map((location) => (
              <option key={location.id} value={location.id}>
                {location.name}
              </option>
            ))}
          </Select>
        )}
      </FormField>
      {query.isError && (
        <button
          type="button"
          className="min-h-11 self-start text-sm font-medium text-link underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          onClick={() => void query.refetch()}
        >
          Carregar os locais novamente
        </button>
      )}
    </>
  );
}
