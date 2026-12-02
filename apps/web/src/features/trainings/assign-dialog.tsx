import {
  getApiGroupsOptions,
  postApiTrainingsByIdAssignmentsMutation,
  type Assignment,
  type PostApiTrainingsByIdAssignmentsData,
} from '@escolinha/api-client';
import { can, type Actor } from '@escolinha/shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useId, useState, type FormEvent } from 'react';
import { Dialog } from '@/components/ui/dialog';
import { Select } from '@/components/ui/select';
import { groupRefOf } from '@/features/groups/group-ref';
import { DialogActions, FormError, RetryNote } from '@/features/groups/ui-parts';
import { todayInBrazil } from '@/lib/format-day';
import { seesEveryAssignment } from './assignment-access';
import {
  ATHLETE_REQUIRED,
  GROUP_REQUIRED,
  addDays,
  assignmentErrorMessage,
} from './assignment-labels';
import { AthleteTargetPicker, type PickedAthlete } from './athlete-target-picker';
import { FormField } from './form-parts';
import { useInvalidateAssignments } from './use-invalidate-assignments';
import {
  WhenWhereFields,
  useActiveLocations,
  whenWhereErrors,
  whenWhereOf,
  type WhenWhere,
  type WhenWhereErrors,
} from './when-where-fields';

type TargetKind = Assignment['target']['kind'];
type CreateBody = PostApiTrainingsByIdAssignmentsData['body'];

const TARGET_KINDS: readonly { value: TargetKind; label: string }[] = [
  { value: 'group', label: 'Uma turma' },
  { value: 'athlete', label: 'Um atleta' },
];

const OLD_LOCATION_HINT = 'O local anterior está desativado. Escolha outro, se quiser.';

/** The active groups the actor may give a training to: their own, or every one for management. */
function useTargetGroups(actor: Actor, enabled: boolean) {
  const query = useQuery({
    ...getApiGroupsOptions(seesEveryAssignment(actor) ? {} : { query: { mine: 'true' } }),
    enabled,
    retry: false,
  });
  const groups = (query.data ?? []).filter(
    (group) =>
      group.active && can(actor, 'assignments.create', { kind: 'group', group: groupRefOf(group) }),
  );
  return { query, groups };
}

/**
 * Gives a training to a group or to one athlete on one date (M5-D8). With `again`, it starts from
 * a scheduled training one week later ("Atribuir de novo"), since M5 has no recurrence.
 */
export function AssignDialog({
  actor,
  trainingId,
  trainingTitle,
  again,
  onClose,
  onCreated,
}: {
  actor: Actor;
  trainingId: string;
  trainingTitle: string;
  again?: Assignment;
  onClose: () => void;
  onCreated: (created: Assignment) => void;
}) {
  const id = useId();
  const invalidate = useInvalidateAssignments();
  const create = useMutation({
    ...postApiTrainingsByIdAssignmentsMutation(),
    // Here and not on `mutate`: this runs even when the dialog was closed while sending. A
    // refusal also refetches, since it may mean the screen is stale (a group deactivated).
    onSettled: () => void invalidate(),
  });
  const [kind, setKind] = useState<TargetKind>(again?.target.kind ?? 'group');
  const [groupId, setGroupId] = useState(
    again?.target.kind === 'group' ? again.target.group.id : '',
  );
  const [athlete, setAthlete] = useState<PickedAthlete | null>(
    again?.target.kind === 'athlete' ? again.target.athlete : null,
  );
  const [when, setWhen] = useState<WhenWhere>(() =>
    again
      ? whenWhereOf(again, addDays(again.date, 7))
      : { date: todayInBrazil(), startTime: '', endTime: '', locationId: '' },
  );
  const [errors, setErrors] = useState<WhenWhereErrors & { target?: string }>({});

  const targets = useTargetGroups(actor, kind === 'group');
  const locations = useActiveLocations();

  const chosenGroup = targets.groups.some((group) => group.id === groupId) ? groupId : '';
  // A place that left the active list since last week is not sent again.
  const locationDropped =
    locations.query.isSuccess &&
    when.locationId !== '' &&
    !locations.active.some((location) => location.id === when.locationId);
  const locationId = locationDropped ? '' : when.locationId;
  // What was pre-filled can only be checked once its list arrived.
  const loading =
    (kind === 'group' && groupId !== '' && targets.query.isLoading) ||
    (when.locationId !== '' && locations.query.isLoading);

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    create.reset();
    const target =
      kind === 'group'
        ? chosenGroup === ''
          ? null
          : { groupId: chosenGroup }
        : athlete && { athleteId: athlete.id };
    const found = {
      ...whenWhereErrors(when),
      ...(!target && { target: kind === 'group' ? GROUP_REQUIRED : ATHLETE_REQUIRED }),
    };
    setErrors(found);
    if (!target || Object.keys(found).length > 0) return;
    const body: CreateBody = {
      ...target,
      date: when.date,
      ...(when.startTime !== '' && { startTime: when.startTime }),
      ...(when.endTime !== '' && { endTime: when.endTime }),
      ...(locationId !== '' && { locationId }),
    };
    // Skipped for a closed dialog: the confirmation and the navigation belong to it.
    create.mutate({ path: { id: trainingId }, body }, { onSuccess: onCreated });
  }

  return (
    <Dialog title={again ? 'Atribuir de novo' : 'Atribuir treino'} onClose={onClose}>
      <form noValidate onSubmit={onSubmit} className="flex flex-col gap-4">
        <p className="break-words text-sm text-muted-foreground">{trainingTitle}</p>
        <fieldset className="flex flex-col gap-1">
          <legend className="mb-1 text-sm font-medium">Para quem</legend>
          <div className="grid grid-cols-2 gap-2">
            {TARGET_KINDS.map(({ value, label }) => (
              <label
                key={value}
                className="flex min-h-11 items-center gap-3 rounded-md border border-border px-3 text-sm font-medium has-[:checked]:border-primary has-[:checked]:bg-muted"
              >
                <input
                  type="radio"
                  name={`${id}-kind`}
                  className="size-5 shrink-0 accent-primary"
                  checked={kind === value}
                  onChange={() => {
                    setKind(value);
                    setErrors({});
                  }}
                />
                {label}
              </label>
            ))}
          </div>
        </fieldset>

        {kind === 'athlete' ? (
          <AthleteTargetPicker selected={athlete} error={errors.target} onSelect={setAthlete} />
        ) : targets.query.isError ? (
          <RetryNote
            message="Não foi possível carregar as turmas."
            onRetry={() => void targets.query.refetch()}
          />
        ) : (
          <>
            <FormField id={`${id}-group`} label="Turma" error={errors.target}>
              {(describedBy) => (
                <Select
                  id={`${id}-group`}
                  aria-describedby={describedBy}
                  disabled={targets.query.isLoading}
                  value={chosenGroup}
                  onChange={(event) => setGroupId(event.target.value)}
                >
                  <option value="">
                    {targets.query.isLoading ? 'Carregando…' : 'Escolha uma turma'}
                  </option>
                  {targets.groups.map((group) => (
                    <option key={group.id} value={group.id}>
                      {group.name}
                    </option>
                  ))}
                </Select>
              )}
            </FormField>
            {targets.query.isSuccess && targets.groups.length === 0 && (
              <p className="text-sm text-muted-foreground">
                Nenhuma turma disponível. Você ainda pode escolher um atleta.
              </p>
            )}
          </>
        )}

        <WhenWhereFields
          value={{ ...when, locationId }}
          errors={errors}
          locations={locations}
          locationHint={locationDropped ? OLD_LOCATION_HINT : undefined}
          onChange={(patch) => setWhen((current) => ({ ...current, ...patch }))}
        />

        {create.isError && <FormError>{assignmentErrorMessage(create.error)}</FormError>}
        <DialogActions
          submitLabel="Atribuir"
          pendingLabel="Atribuindo…"
          pending={create.isPending}
          disabled={loading}
          onCancel={onClose}
        />
      </form>
    </Dialog>
  );
}
