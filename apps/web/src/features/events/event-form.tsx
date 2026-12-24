import {
  patchApiEventsByIdMutation,
  postApiEventsMutation,
  putApiEventsByIdTemplateMutation,
  type EventFullView,
} from '@escolinha/api-client';
import {
  BRAZILIAN_STATES,
  COMPETITION_LEVELS,
  competitionLevelLabels,
  EVENT_ACCESS,
  EVENT_TYPES,
  eventAccessLabels,
  eventTypeLabels,
} from '@escolinha/shared';
import { useMutation } from '@tanstack/react-query';
import { useId, useRef, useState, type ComponentProps, type ReactNode } from 'react';
import { useController, useForm, useWatch, type Control } from 'react-hook-form';
import { useNavigate } from 'react-router';
import { FileUploadButton } from '@/components/file-upload-button';
import { Button } from '@/components/ui/button';
import { DateField, type DateFieldProps } from '@/components/ui/date-field';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { PageColumns } from '@/components/ui/page';
import { Select, type SelectProps } from '@/components/ui/select';
import { toast } from '@/components/ui/sonner';
import { FormError, LoadingNote, RetryNote } from '@/features/groups/ui-parts';
import { cn } from '@/lib/utils';
import { useCategories, useSavedEvent } from './event-queries';
import { addHours } from './event-time';
import {
  bodyOf,
  changesBetween,
  EMPTY_VALUES,
  formErrors,
  valuesOf,
  type EventFormErrors,
  type EventFormValues,
} from './form-values';
import {
  ATTENDANCE_HINT,
  AUTHORIZATIONS_WARNING,
  eventErrorMessage,
  SAVE_ERROR,
  TEMPLATE_ERROR,
  TEMPLATE_FAILED,
  TEMPLATE_NOT_PDF,
  TEMPLATE_TOO_LARGE,
} from './labels';

const MAX_TEMPLATE_BYTES = 10 * 1024 * 1024;
const TEXTAREA =
  'min-h-28 w-full rounded-md border border-border bg-background px-3 py-2 text-base focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring';

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <fieldset className="flex min-w-0 flex-col gap-4 rounded-lg border border-border p-4">
      <legend className="px-1 text-lg font-semibold">{title}</legend>
      {children}
    </fieldset>
  );
}

/** A label, its control and, under it, the error linked by `aria-describedby`. */
function Field({
  id,
  label,
  error,
  children,
}: {
  id: string;
  label: string;
  error?: string | undefined;
  children: (props: {
    id: string;
    'aria-invalid': true | undefined;
    'aria-describedby': string | undefined;
  }) => ReactNode;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <Label htmlFor={id}>{label}</Label>
      {children({
        id,
        'aria-invalid': error ? true : undefined,
        'aria-describedby': error ? `${id}-error` : undefined,
      })}
      {error && (
        <p id={`${id}-error`} className="text-sm font-medium text-danger">
          {error}
        </p>
      )}
    </div>
  );
}

/**
 * A Select tied to the form. Not `register`: the list is not a native field, so the form needs the
 * value and the change handed over explicitly (it also keeps `reset` and `setValue` in sync).
 */
function FormSelect({
  name,
  control,
  children,
  ...props
}: Omit<SelectProps, 'name' | 'value' | 'defaultValue' | 'onChange' | 'onBlur' | 'ref'> & {
  name: 'type' | 'state' | 'level';
  control: Control<EventFormValues>;
}) {
  const { field } = useController({ name, control });
  return (
    <Select
      {...props}
      name={field.name}
      ref={field.ref}
      value={field.value}
      onChange={(event) => field.onChange(event.target.value)}
      onBlur={field.onBlur}
    >
      {children}
    </Select>
  );
}

/**
 * A DateField tied to the form. Not `register`: the field is not a native input, so the form needs
 * the value and the change handed over explicitly (the same as `FormSelect`). `after` runs once the
 * form holds the new value, as the `onChange` option of `register` did.
 */
function FormDate({
  name,
  control,
  after,
  ...props
}: Omit<DateFieldProps, 'name' | 'value' | 'defaultValue' | 'onChange' | 'onBlur' | 'ref'> & {
  name: 'startDate' | 'endDate';
  control: Control<EventFormValues>;
  after?: () => void;
}) {
  const { field } = useController({ name, control });
  return (
    <DateField
      {...props}
      name={field.name}
      ref={field.ref}
      value={field.value}
      onChange={(event) => {
        field.onChange(event.target.value);
        after?.();
      }}
      onBlur={field.onBlur}
    />
  );
}

function Choice({
  label,
  hint,
  type = 'checkbox',
  ...input
}: {
  label: string;
  hint?: string;
  type?: 'checkbox' | 'radio';
} & Omit<ComponentProps<'input'>, 'type'>) {
  const hintId = useId();
  return (
    <div className="flex flex-col">
      <label className="flex min-h-11 items-center gap-3 text-base">
        <input
          type={type}
          className="size-5 shrink-0 accent-primary"
          aria-describedby={hint ? hintId : undefined}
          {...input}
        />
        <span className={cn(input.disabled && 'text-muted-foreground')}>{label}</span>
      </label>
      {hint && (
        <p id={hintId} className="text-sm text-muted-foreground">
          {hint}
        </p>
      )}
    </div>
  );
}

/** Create an event, or edit one (`event` given): the fields of M7-D2 in sections. */
export function EventForm({ event }: { event?: EventFullView }) {
  const id = useId();
  const navigate = useNavigate();
  const remember = useSavedEvent();
  const categories = useCategories();
  // What the form opened with: a later refetch must not turn it into "changes".
  const [initial] = useState(() => (event ? valuesOf(event) : EMPTY_VALUES));
  const { register, handleSubmit, setValue, getValues, control } = useForm<EventFormValues>({
    defaultValues: initial,
  });
  const [type, access, categoryIds, needsAuthorization] = useWatch({
    control,
    name: ['type', 'access', 'categoryIds', 'requiresTravelAuthorization'],
  });
  const [startDate, startTime, endDate, endTime, location, city, uf] = useWatch({
    control,
    name: ['startDate', 'startTime', 'endDate', 'endTime', 'location', 'city', 'state'],
  });
  // An approved term was signed for this trip: when and where. The approvals stay (M7-D11).
  const tripChanged =
    event?.hasApprovedAuthorizations === true &&
    Object.keys(
      changesBetween(initial, {
        ...initial,
        startDate,
        startTime,
        endDate,
        endTime,
        location,
        city,
        state: uf,
      }),
    ).length > 0;
  const [errors, setErrors] = useState<EventFormErrors>({});
  const [file, setFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  // A new event ends two hours after it starts until someone types the end (M7-D2).
  const endTyped = useRef(event !== undefined);

  const create = useMutation(postApiEventsMutation());
  const update = useMutation(patchApiEventsByIdMutation());
  const upload = useMutation(putApiEventsByIdTemplateMutation());
  const pending = create.isPending || update.isPending || upload.isPending;

  function followStart() {
    const { startDate, startTime } = getValues();
    if (endTyped.current || startDate === '' || startTime === '') return;
    const end = addHours({ date: startDate, time: startTime }, 2);
    setValue('endDate', end.date);
    setValue('endTime', end.time);
  }
  const typedEnd = () => {
    endTyped.current = true;
  };

  function chooseFile(chosen: File | undefined) {
    if (!chosen) return;
    const refused =
      chosen.type !== 'application/pdf'
        ? TEMPLATE_NOT_PDF
        : chosen.size > MAX_TEMPLATE_BYTES
          ? TEMPLATE_TOO_LARGE
          : null;
    setFileError(refused);
    setFile(refused ? null : chosen);
  }

  const submit = handleSubmit(async (values) => {
    setProblem(null);
    const found = formErrors(values);
    setErrors(found);
    if (Object.keys(found).length > 0) return;

    const template = values.requiresTravelAuthorization ? file : null;
    let saved = event;
    let wrote = false;
    try {
      if (!event) {
        saved = await create.mutateAsync({ body: bodyOf(values) });
        wrote = true;
      } else {
        const changes = changesBetween(initial, values);
        if (Object.keys(changes).length > 0) {
          saved = await update.mutateAsync({
            path: { id: event.id },
            body: changes,
          });
          wrote = true;
        }
      }
    } catch (error) {
      setProblem(eventErrorMessage(error, SAVE_ERROR));
      return;
    }
    if (!saved) return;
    if (wrote) remember(saved);

    if (template) {
      try {
        remember(await upload.mutateAsync({ path: { id: saved.id }, body: { file: template } }));
      } catch (error) {
        // Nothing else was saved: stay here, so the file can be sent again.
        if (!wrote) return setProblem(eventErrorMessage(error, TEMPLATE_ERROR));
        // The event exists now; submitting the form again would create it twice.
        toast.error(TEMPLATE_FAILED);
      }
    }
    await navigate(`/eventos/${saved.id}`);
  });

  const selectable = (categories.data ?? []).filter(
    (category) => category.active || categoryIds.includes(category.id),
  );

  return (
    <form noValidate onSubmit={(e) => void submit(e)} className="flex flex-col gap-4">
      <PageColumns>
        <Section title="Sobre o evento">
          <Field id={`${id}-title`} label="Título" error={errors.title}>
            {(props) => (
              <Input {...props} maxLength={120} autoComplete="off" {...register('title')} />
            )}
          </Field>
          <Field id={`${id}-type`} label="Tipo" error={errors.type}>
            {(props) => (
              <FormSelect {...props} control={control} name="type">
                <option value="">Escolha o tipo</option>
                {EVENT_TYPES.map((value) => (
                  <option key={value} value={value}>
                    {eventTypeLabels[value]}
                  </option>
                ))}
              </FormSelect>
            )}
          </Field>
          <p className="text-sm text-muted-foreground">Horários de Brasília.</p>
          <div className="grid grid-cols-2 items-start gap-3 large-text:grid-cols-1">
            <Field id={`${id}-start-date`} label="Data de início" error={errors.startDate}>
              {(props) => (
                <FormDate {...props} control={control} name="startDate" after={followStart} />
              )}
            </Field>
            <Field id={`${id}-start-time`} label="Hora de início">
              {(props) => (
                <Input
                  {...props}
                  type="time"
                  {...register('startTime', { onChange: followStart })}
                />
              )}
            </Field>
            <Field id={`${id}-end-date`} label="Data de término" error={errors.endDate}>
              {(props) => <FormDate {...props} control={control} name="endDate" after={typedEnd} />}
            </Field>
            <Field id={`${id}-end-time`} label="Hora de término">
              {(props) => (
                <Input {...props} type="time" {...register('endTime', { onChange: typedEnd })} />
              )}
            </Field>
          </div>
          <Field id={`${id}-location`} label="Local">
            {(props) => <Input {...props} maxLength={200} {...register('location')} />}
          </Field>
          <div className="grid grid-cols-[1fr_auto] items-start gap-3">
            <Field id={`${id}-city`} label="Cidade">
              {(props) => <Input {...props} maxLength={80} {...register('city')} />}
            </Field>
            <Field id={`${id}-state`} label="UF">
              {(props) => (
                <FormSelect {...props} control={control} name="state">
                  <option value="">Não informada</option>
                  {BRAZILIAN_STATES.map((value) => (
                    <option key={value} value={value}>
                      {value}
                    </option>
                  ))}
                </FormSelect>
              )}
            </Field>
          </div>
          <Field id={`${id}-description`} label="Descrição">
            {(props) => (
              <textarea
                {...props}
                maxLength={4000}
                className={TEXTAREA}
                {...register('description')}
              />
            )}
          </Field>
          <Field id={`${id}-info`} label="Link de informações" error={errors.infoUrl}>
            {(props) => (
              <Input
                {...props}
                type="url"
                inputMode="url"
                maxLength={500}
                placeholder="https://"
                {...register('infoUrl')}
              />
            )}
          </Field>
          <Field id={`${id}-results`} label="Link de resultados" error={errors.resultsUrl}>
            {(props) => (
              <Input
                {...props}
                type="url"
                inputMode="url"
                maxLength={500}
                placeholder="https://"
                {...register('resultsUrl')}
              />
            )}
          </Field>
        </Section>

        <div className="flex min-w-0 flex-col gap-4">
          {type === 'external_competition' && (
            <Section title="Competição">
              <Field id={`${id}-level`} label="Nível">
                {(props) => (
                  <FormSelect {...props} control={control} name="level">
                    <option value="">Não informado</option>
                    {COMPETITION_LEVELS.map((value) => (
                      <option key={value} value={value}>
                        {competitionLevelLabels[value]}
                      </option>
                    ))}
                  </FormSelect>
                )}
              </Field>
              <Field id={`${id}-organizer`} label="Organizador">
                {(props) => <Input {...props} maxLength={120} {...register('organizerName')} />}
              </Field>
              <fieldset className="flex flex-col">
                <legend className="text-sm font-medium">Categorias</legend>
                {categories.isError ? (
                  <RetryNote
                    message="Não foi possível carregar as categorias."
                    onRetry={() => void categories.refetch()}
                  />
                ) : categories.isPending ? (
                  <LoadingNote />
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-3">
                    {selectable.map((category) => (
                      <Choice
                        key={category.id}
                        label={category.name}
                        checked={categoryIds.includes(category.id)}
                        onChange={(change) =>
                          setValue(
                            'categoryIds',
                            change.target.checked
                              ? [...categoryIds, category.id]
                              : categoryIds.filter((chosen) => chosen !== category.id),
                          )
                        }
                      />
                    ))}
                  </div>
                )}
              </fieldset>
            </Section>
          )}

          <Section title="Participação">
            <fieldset className="flex flex-col">
              <legend className="text-sm font-medium">Quem pode participar</legend>
              {EVENT_ACCESS.map((value) => (
                <Choice
                  key={value}
                  type="radio"
                  value={value}
                  label={eventAccessLabels[value]}
                  {...register('access', {
                    onChange: () => {
                      if (getValues('access') !== 'open') setValue('showOnWebsite', false);
                    },
                  })}
                />
              ))}
              <p className="text-sm text-muted-foreground">
                Aberto: todos veem e podem participar. Exclusivo: só os convocados veem.
              </p>
            </fieldset>
            <Choice
              label="Conta na frequência"
              hint={ATTENDANCE_HINT}
              disabled={event !== undefined && !event.canChangeAttendance}
              {...register('countsForAttendance')}
            />
            <Choice
              label="Exige autorização de viagem"
              {...register('requiresTravelAuthorization')}
            />
            {needsAuthorization && (
              <div className="flex min-w-0 flex-col gap-2">
                <p className="text-sm text-muted-foreground [overflow-wrap:anywhere]">
                  {event?.ownTemplate
                    ? `Modelo atual: ${event.ownTemplate.name}`
                    : 'Sem modelo próprio, vale o modelo padrão.'}
                </p>
                <FileUploadButton
                  id={`${id}-template`}
                  accept="application/pdf"
                  describedBy={fileError ? `${id}-template-error` : undefined}
                  invalid={fileError !== null}
                  disabled={pending}
                  onChoose={chooseFile}
                >
                  Escolher modelo (PDF)
                </FileUploadButton>
                {file && <p className="text-sm [overflow-wrap:anywhere]">{file.name}</p>}
                {fileError && (
                  <p id={`${id}-template-error`} role="alert" className="text-sm text-danger">
                    {fileError}
                  </p>
                )}
              </div>
            )}
            <Choice
              label="Mostrar no site"
              hint="Disponível só para eventos abertos."
              disabled={access !== 'open'}
              {...register('showOnWebsite')}
            />
          </Section>
        </div>
      </PageColumns>

      {tripChanged && (
        <p role="status" className="rounded-md border border-danger p-3 text-sm font-medium">
          {AUTHORIZATIONS_WARNING}
        </p>
      )}
      {problem && <FormError>{problem}</FormError>}
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button
          type="button"
          variant="secondary"
          onClick={() => void navigate(event ? `/eventos/${event.id}` : '/eventos')}
        >
          Cancelar
        </Button>
        <Button type="submit" disabled={pending}>
          {pending ? 'Salvando…' : event ? 'Salvar' : 'Criar evento'}
        </Button>
      </div>
    </form>
  );
}
