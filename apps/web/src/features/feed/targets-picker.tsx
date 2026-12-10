import { getApiPostsTargetsOptions, type PostTargetDetail } from '@escolinha/api-client';
import {
  POST_TARGET_ROLES,
  postTargetKindLabels,
  postTargetRoleLabels,
  type PostTarget,
} from '@escolinha/shared';
import { useQuery } from '@tanstack/react-query';
import { useId, useMemo, useState } from 'react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { LoadingNote, RetryNote } from '@/features/groups/ui-parts';
import { cn } from '@/lib/utils';
import { TARGETS_LOAD_ERROR } from './labels';
import { targetKey } from './post-form-values';

export interface TargetsPickerProps {
  value: readonly PostTarget[];
  onChange: (next: PostTarget[]) => void;
  canTargetAllOrRoles: boolean;
  initialTargets?: readonly PostTargetDetail[];
  error?: string | undefined;
  disabled?: boolean | undefined;
}

function TargetCheckbox({
  label,
  checked,
  disabled,
  onToggle,
}: {
  label: string;
  checked: boolean;
  disabled?: boolean | undefined;
  onToggle: (checked: boolean) => void;
}) {
  return (
    <label className="flex min-h-11 items-center gap-3 text-base">
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onToggle(event.currentTarget.checked)}
        className="size-5 shrink-0 accent-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      />
      <span className={cn('min-w-0 [overflow-wrap:anywhere]', disabled && 'text-muted-foreground')}>
        {label}
      </span>
    </label>
  );
}

/**
 * Audience picker fed by `GET /api/posts/targets` (M8-D2, M8-D3).
 * Staff sees "Todos", roles, active groups and active athletes; selecting "Todos" disables and
 * excludes all other targets. Coaches see only their coached groups and coached athletes.
 */
export function TargetsPicker({
  value,
  onChange,
  canTargetAllOrRoles,
  initialTargets,
  error,
  disabled,
}: TargetsPickerProps) {
  const filterId = useId();
  const errorId = useId();
  const [athleteFilter, setAthleteFilter] = useState('');

  const targetsQuery = useQuery({
    ...getApiPostsTargetsOptions(),
    retry: false,
  });

  const selectedKeys = useMemo(() => new Set(value.map(targetKey)), [value]);
  const everyoneSelected = selectedKeys.has('everyone');

  // Include any initial group/athlete targets not returned by the active targets list (e.g. an
  // archived group on an edited post) so the editor can still inspect or remove them.
  const groups = useMemo(() => {
    const map = new Map<string, string>();
    for (const group of targetsQuery.data?.groups ?? []) {
      map.set(group.id, group.name);
    }
    for (const target of initialTargets ?? []) {
      if (target.kind === 'group' && !map.has(target.groupId)) {
        map.set(target.groupId, target.name);
      }
    }
    return [...map.entries()].map(([id, name]) => ({ id, name }));
  }, [initialTargets, targetsQuery.data?.groups]);

  const athletes = useMemo(() => {
    const map = new Map<string, string>();
    for (const athlete of targetsQuery.data?.athletes ?? []) {
      map.set(athlete.id, athlete.name);
    }
    for (const target of initialTargets ?? []) {
      if (target.kind === 'athlete' && !map.has(target.athleteId)) {
        map.set(target.athleteId, target.name);
      }
    }
    return [...map.entries()].map(([id, name]) => ({ id, name }));
  }, [initialTargets, targetsQuery.data?.athletes]);

  const normalizedFilter = athleteFilter.trim().toLocaleLowerCase('pt-BR');
  const visibleAthletes = useMemo(() => {
    if (!normalizedFilter) return athletes;
    return athletes.filter((athlete) =>
      athlete.name.toLocaleLowerCase('pt-BR').includes(normalizedFilter),
    );
  }, [athletes, normalizedFilter]);

  function toggleEveryone(checked: boolean) {
    if (checked) {
      onChange([{ kind: 'everyone' }]);
    } else {
      onChange(value.filter((t) => t.kind !== 'everyone'));
    }
  }

  function toggleTarget(target: PostTarget, checked: boolean) {
    const key = targetKey(target);
    const withoutEveryone = value.filter((t) => t.kind !== 'everyone');
    if (checked) {
      if (withoutEveryone.some((t) => targetKey(t) === key)) return;
      onChange([...withoutEveryone, target]);
    } else {
      onChange(withoutEveryone.filter((t) => targetKey(t) !== key));
    }
  }

  if (targetsQuery.isPending) {
    return <LoadingNote />;
  }

  if (targetsQuery.isError) {
    return <RetryNote message={TARGETS_LOAD_ERROR} onRetry={() => void targetsQuery.refetch()} />;
  }

  const otherDisabled = Boolean(disabled) || everyoneSelected;
  const coachHasNoTargets = !canTargetAllOrRoles && groups.length === 0 && athletes.length === 0;

  return (
    <div className="flex min-w-0 flex-col gap-4" aria-describedby={error ? errorId : undefined}>
      {canTargetAllOrRoles && (
        <div className="flex flex-col gap-1">
          <TargetCheckbox
            label={postTargetKindLabels.everyone}
            checked={everyoneSelected}
            disabled={disabled}
            onToggle={toggleEveryone}
          />
          <p className="text-sm text-muted-foreground">
            Ao escolher &ldquo;Todos&rdquo;, os demais destinos ficam desabilitados.
          </p>
        </div>
      )}

      {canTargetAllOrRoles && (
        <div className="flex flex-col gap-1">
          <p className="text-sm font-medium text-foreground">Perfis</p>
          <div className="grid grid-cols-1 gap-1 sm:grid-cols-3">
            {POST_TARGET_ROLES.map((role) => (
              <TargetCheckbox
                key={role}
                label={postTargetRoleLabels[role]}
                checked={selectedKeys.has(`role:${role}`)}
                disabled={otherDisabled}
                onToggle={(checked) => toggleTarget({ kind: 'role', role }, checked)}
              />
            ))}
          </div>
        </div>
      )}

      {coachHasNoTargets && (
        <p className="text-sm text-muted-foreground">
          Você não tem grupos ou atletas vinculados para publicar.
        </p>
      )}

      {groups.length > 0 && (
        <div className="flex flex-col gap-1">
          <p className="text-sm font-medium text-foreground">Grupos</p>
          <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
            {groups.map((group) => (
              <TargetCheckbox
                key={group.id}
                label={group.name}
                checked={selectedKeys.has(`group:${group.id}`)}
                disabled={otherDisabled}
                onToggle={(checked) => toggleTarget({ kind: 'group', groupId: group.id }, checked)}
              />
            ))}
          </div>
        </div>
      )}

      {athletes.length > 0 && (
        <div className="flex flex-col gap-2">
          <p className="text-sm font-medium text-foreground">Atletas</p>
          {athletes.length > 6 && (
            <div className="flex flex-col gap-1">
              <Label htmlFor={filterId} className="sr-only">
                Filtrar atletas
              </Label>
              <Input
                id={filterId}
                type="search"
                value={athleteFilter}
                disabled={otherDisabled}
                onChange={(event) => setAthleteFilter(event.currentTarget.value)}
                placeholder="Filtrar atletas pelo nome"
              />
            </div>
          )}
          {visibleAthletes.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nenhum atleta encontrado.</p>
          ) : (
            <div className="grid max-h-56 grid-cols-1 gap-1 overflow-y-auto sm:grid-cols-2">
              {visibleAthletes.map((athlete) => (
                <TargetCheckbox
                  key={athlete.id}
                  label={athlete.name}
                  checked={selectedKeys.has(`athlete:${athlete.id}`)}
                  disabled={otherDisabled}
                  onToggle={(checked) =>
                    toggleTarget({ kind: 'athlete', athleteId: athlete.id }, checked)
                  }
                />
              ))}
            </div>
          )}
        </div>
      )}

      {error && (
        <p id={errorId} role="alert" className="text-sm font-medium text-danger">
          {error}
        </p>
      )}
    </div>
  );
}
