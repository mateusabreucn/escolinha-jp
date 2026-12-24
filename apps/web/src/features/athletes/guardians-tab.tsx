import {
  getApiAthletesByIdGuardiansOptions,
  patchApiAthletesByIdGuardiansByPersonIdMutation,
  postApiAthletesByIdGuardiansByPersonIdInviteMutation,
  type Guardian,
} from '@escolinha/api-client';
import {
  GUARDIAN_RELATIONSHIPS,
  guardianRelationshipLabels,
  type GuardianRelationship,
} from '@escolinha/shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Plus, Users } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { PageActions } from '@/components/ui/page';
import { Select } from '@/components/ui/select';
import { toast } from '@/components/ui/sonner';
import { messageForError } from '@/features/auth/api-error';
import { maskPhone } from '@/lib/masks';
import { AddGuardianDialog } from './add-guardian-dialog';
import { CoachGuardianList } from './coach-guardian-list';
import { EditGuardianContactDialog } from './edit-guardian-contact-dialog';
import { useInvalidateAthletes } from './hooks';
import { ATHLETE_ERROR_CODES, GENERIC_ATHLETE_ERROR } from './labels';
import { RemoveGuardianDialog } from './remove-guardian-dialog';
import { TabError, TabLoading } from './tab-states';

const LOGIN_STATUS_LABELS: Record<Guardian['loginStatus'], string> = {
  none: 'Sem acesso',
  invited: 'Convite enviado',
  active: 'Acesso ativo',
  inactive: 'Acesso inativo',
};

/**
 * The "Responsáveis" tab. Everyone who may read it sees the list, in the shape of the response's
 * `view`; adding, editing, removing and inviting are for management and admin (`canManage`). The
 * API stays the authority.
 */
export function GuardiansTab({ athleteId, canManage }: { athleteId: string; canManage: boolean }) {
  const guardians = useQuery({
    ...getApiAthletesByIdGuardiansOptions({ path: { id: athleteId } }),
    retry: false,
  });
  const invalidate = useInvalidateAthletes();
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<Guardian | null>(null);
  const [removing, setRemoving] = useState<Guardian | null>(null);
  const refreshed = {
    onSuccess: () => void invalidate(),
    onError: (error: unknown) =>
      toast.error(messageForError(error, ATHLETE_ERROR_CODES, GENERIC_ATHLETE_ERROR)),
  };
  const edit = useMutation({
    ...patchApiAthletesByIdGuardiansByPersonIdMutation(),
    ...refreshed,
  });
  const invite = useMutation({
    ...postApiAthletesByIdGuardiansByPersonIdInviteMutation(),
    ...refreshed,
  });

  if (guardians.isPending) return <TabLoading />;
  if (guardians.isError) {
    return (
      <TabError
        error={guardians.error}
        message="Não foi possível carregar os responsáveis."
        onRetry={() => void guardians.refetch()}
      />
    );
  }

  // A coach's list carries names, relationship and phone only (M5-D1): nothing else to show.
  if (guardians.data.view === 'coach') {
    return <CoachGuardianList guardians={guardians.data.guardians} />;
  }

  const rows = guardians.data.guardians;
  const busy = edit.isPending || invite.isPending;

  function startAction() {
    edit.reset();
    invite.reset();
  }

  function patch(
    guardian: Guardian,
    body: { isPrimary: true } | { relationship: GuardianRelationship },
  ) {
    startAction();
    edit.mutate(
      { path: { id: athleteId, personId: guardian.personId }, body },
      {
        onSuccess: () => {
          toast.success(
            'isPrimary' in body ? 'Responsável principal atualizado.' : 'Parentesco atualizado.',
          );
        },
      },
    );
  }

  function sendInvite(guardian: Guardian) {
    startAction();
    invite.mutate(
      { path: { id: athleteId, personId: guardian.personId } },
      {
        onSuccess: (result) => {
          toast.success(`Convite ${result.resent ? 'reenviado' : 'enviado'} para ${result.email}.`);
        },
      },
    );
  }

  return (
    <>
      {canManage && (
        <PageActions>
          <Button
            type="button"
            onClick={() => {
              startAction();
              setAdding(true);
            }}
          >
            <Plus aria-hidden className="size-4" />
            Adicionar responsável
          </Button>
        </PageActions>
      )}
      {rows.length === 0 ? (
        <EmptyState
          icon={Users}
          title="Nenhum responsável vinculado."
          {...(canManage && {
            description: 'Use “Adicionar responsável” para vincular o primeiro.',
          })}
        />
      ) : (
        <ul aria-label="Responsáveis" className="grid items-start gap-3 xl:grid-cols-2">
          {rows.map((guardian) => (
            <GuardianItem
              key={guardian.personId}
              guardian={guardian}
              canManage={canManage}
              busy={busy}
              onMakePrimary={() => patch(guardian, { isPrimary: true })}
              onRelationship={(relationship) => patch(guardian, { relationship })}
              onEditContact={() => {
                startAction();
                setEditing(guardian);
              }}
              onRemove={() => {
                startAction();
                setRemoving(guardian);
              }}
              onInvite={() => sendInvite(guardian)}
            />
          ))}
        </ul>
      )}
      {adding && (
        <AddGuardianDialog
          athleteId={athleteId}
          onClose={() => setAdding(false)}
          onLinked={(result) => {
            setAdding(false);
            toast.success(
              result.match === 'existing'
                ? 'Esta pessoa já estava cadastrada: o vínculo foi criado com os dados que já existiam.'
                : 'Responsável adicionado.',
            );
          }}
        />
      )}
      {editing && (
        <EditGuardianContactDialog
          athleteId={athleteId}
          guardian={editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            toast.success('Contato atualizado.');
          }}
        />
      )}
      {removing && (
        <RemoveGuardianDialog
          athleteId={athleteId}
          guardian={removing}
          onClose={() => setRemoving(null)}
          onRemoved={() => {
            setRemoving(null);
            toast.success('Responsável removido.');
          }}
        />
      )}
    </>
  );
}

function GuardianItem({
  guardian,
  canManage,
  busy,
  onMakePrimary,
  onRelationship,
  onEditContact,
  onRemove,
  onInvite,
}: {
  guardian: Guardian;
  canManage: boolean;
  busy: boolean;
  onMakePrimary: () => void;
  onRelationship: (relationship: GuardianRelationship) => void;
  onEditContact: () => void;
  onRemove: () => void;
  onInvite: () => void;
}) {
  const canInvite = guardian.loginStatus === 'none' || guardian.loginStatus === 'invited';
  return (
    <li
      aria-label={guardian.fullName}
      className="flex flex-col gap-3 rounded-lg border border-border bg-background p-4 shadow-sm"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="min-w-0 break-words font-semibold">{guardian.fullName}</p>
        {guardian.isPrimary && (
          <span className="shrink-0 rounded-full border border-primary px-2 py-0.5 text-xs font-medium text-primary">
            Principal
          </span>
        )}
      </div>
      <dl className="flex flex-col gap-1 text-sm">
        <div className="flex flex-wrap gap-x-2">
          <dt className="text-muted-foreground">Parentesco</dt>
          <dd>
            {canManage ? (
              <Select
                aria-label={`Parentesco de ${guardian.fullName}`}
                value={guardian.relationship}
                disabled={busy}
                onChange={(event) => onRelationship(event.target.value as GuardianRelationship)}
              >
                {GUARDIAN_RELATIONSHIPS.map((value) => (
                  <option key={value} value={value}>
                    {guardianRelationshipLabels[value]}
                  </option>
                ))}
              </Select>
            ) : (
              guardianRelationshipLabels[guardian.relationship]
            )}
          </dd>
        </div>
        <div className="flex flex-wrap gap-x-2">
          <dt className="text-muted-foreground">Acesso ao sistema</dt>
          <dd>{LOGIN_STATUS_LABELS[guardian.loginStatus]}</dd>
        </div>
        {guardian.phone && (
          <div className="flex flex-wrap gap-x-2">
            <dt className="text-muted-foreground">Telefone</dt>
            <dd>{maskPhone(guardian.phone)}</dd>
          </div>
        )}
        {guardian.contactEmail && (
          <div className="flex flex-wrap gap-x-2">
            <dt className="text-muted-foreground">E-mail</dt>
            <dd className="min-w-0 break-all">{guardian.contactEmail}</dd>
          </div>
        )}
      </dl>
      {canManage && (
        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
          {!guardian.isPrimary && (
            <Button type="button" variant="secondary" disabled={busy} onClick={onMakePrimary}>
              Tornar principal
            </Button>
          )}
          {canInvite && (
            <Button type="button" variant="secondary" disabled={busy} onClick={onInvite}>
              {guardian.loginStatus === 'invited' ? 'Reenviar convite' : 'Enviar convite'}
            </Button>
          )}
          <Button type="button" variant="secondary" disabled={busy} onClick={onEditContact}>
            Editar contato
          </Button>
          <Button type="button" variant="secondary" disabled={busy} onClick={onRemove}>
            Remover
          </Button>
        </div>
      )}
    </li>
  );
}
