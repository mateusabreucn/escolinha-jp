import type { EventFullView, PostApiEventsData } from '@escolinha/api-client';
import { eventTooLong, eventUpdateSchema } from '@escolinha/shared';
import { instantOf, wallTimeOf } from './event-time';

type Body = PostApiEventsData['body'];

/** The form as it is typed: '' means empty. */
export interface EventFormValues {
  title: string;
  type: Body['type'] | '';
  access: NonNullable<Body['access']>;
  startDate: string;
  startTime: string;
  endDate: string;
  endTime: string;
  location: string;
  city: string;
  state: NonNullable<Body['state']> | '';
  description: string;
  infoUrl: string;
  resultsUrl: string;
  level: NonNullable<Body['level']> | '';
  organizerName: string;
  categoryIds: string[];
  countsForAttendance: boolean;
  requiresTravelAuthorization: boolean;
  showOnWebsite: boolean;
}

export const EMPTY_VALUES: EventFormValues = {
  title: '',
  type: '',
  access: 'exclusive',
  startDate: '',
  startTime: '',
  endDate: '',
  endTime: '',
  location: '',
  city: '',
  state: '',
  description: '',
  infoUrl: '',
  resultsUrl: '',
  level: '',
  organizerName: '',
  categoryIds: [],
  countsForAttendance: false,
  requiresTravelAuthorization: false,
  showOnWebsite: false,
};

export function valuesOf(event: EventFullView): EventFormValues {
  const start = wallTimeOf(event.startsAt);
  const end = wallTimeOf(event.endsAt);
  return {
    title: event.title,
    type: event.type,
    access: event.access,
    startDate: start.date,
    startTime: start.time,
    endDate: end.date,
    endTime: end.time,
    location: event.location ?? '',
    city: event.city ?? '',
    state: (event.state ?? '') as EventFormValues['state'],
    description: event.description ?? '',
    infoUrl: event.infoUrl ?? '',
    resultsUrl: event.resultsUrl ?? '',
    level: event.level ?? '',
    organizerName: event.organizerName ?? '',
    categoryIds: event.categoryIds,
    countsForAttendance: event.countsForAttendance,
    requiresTravelAuthorization: event.requiresTravelAuthorization,
    showOnWebsite: event.showOnWebsite,
  };
}

const orNull = (value: string) => value.trim() || null;
const instantOrEmpty = (date: string, time: string) =>
  date === '' || time === '' ? '' : instantOf(date, time);

/**
 * What the form means to the API: `null` clears an optional field, the competition fields exist
 * only for competitions and only an open event goes to the site (M7-D37).
 */
export function bodyOf(values: EventFormValues) {
  const competition = values.type === 'external_competition';
  return {
    title: values.title.trim(),
    type: values.type as Body['type'],
    access: values.access,
    startsAt: instantOrEmpty(values.startDate, values.startTime),
    endsAt: instantOrEmpty(values.endDate, values.endTime),
    location: orNull(values.location),
    city: orNull(values.city),
    state: values.state || null,
    description: orNull(values.description),
    infoUrl: orNull(values.infoUrl),
    resultsUrl: orNull(values.resultsUrl),
    level: competition ? values.level || null : null,
    organizerName: competition ? orNull(values.organizerName) : null,
    categoryIds: competition ? [...values.categoryIds].sort() : [],
    countsForAttendance: values.countsForAttendance,
    requiresTravelAuthorization: values.requiresTravelAuthorization,
    showOnWebsite: values.access === 'open' && values.showOnWebsite,
  } satisfies Body;
}

/** Only what the person changed since the form opened: the body of `PATCH /events/:id`. */
export function changesBetween(before: EventFormValues, after: EventFormValues): Partial<Body> {
  const was: Record<string, unknown> = bodyOf(before);
  return Object.fromEntries(
    Object.entries(bodyOf(after)).filter(
      ([field, value]) => JSON.stringify(value) !== JSON.stringify(was[field]),
    ),
  );
}

export type EventFormField = 'title' | 'type' | 'startDate' | 'endDate' | 'infoUrl' | 'resultsUrl';
export type EventFormErrors = Partial<Record<EventFormField, string>>;

const URL_ERROR = 'Use um endereço que comece com https://.';

export function formErrors(values: EventFormValues): EventFormErrors {
  const body = bodyOf(values);
  const errors: EventFormErrors = {};
  if (body.title === '') errors.title = 'Informe o título.';
  if (values.type === '') errors.type = 'Escolha o tipo.';
  if (body.startsAt === '') errors.startDate = 'Informe a data e a hora de início.';
  if (body.endsAt === '') {
    errors.endDate = 'Informe a data e a hora de término.';
  } else if (body.startsAt !== '') {
    if (body.endsAt <= body.startsAt) errors.endDate = 'O evento deve terminar depois de começar.';
    else if (eventTooLong(body)) errors.endDate = 'Um evento pode durar no máximo 14 dias.';
  }
  // The same URL rule the API applies.
  const urls = eventUpdateSchema.safeParse({ infoUrl: body.infoUrl, resultsUrl: body.resultsUrl });
  for (const issue of urls.error?.issues ?? []) {
    const field = issue.path[0];
    if (field === 'infoUrl' || field === 'resultsUrl') errors[field] = URL_ERROR;
  }
  return errors;
}
