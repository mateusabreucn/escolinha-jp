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
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/select';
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
  const [notice, setNotice] = useState<string | null>(null);
  const edit = useMutation(patchApiAthletesByIdGuardiansByPersonIdMutation());
  const invite = useMutation(postApiAthletesByIdGuardiansByPersonIdInviteMutation());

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
  const failure = edit.isError ? edit.error : invite.isError ? invite.error : null;

  function startAction() {
    setNotice(null);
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
          setNotice(
            'isPrimary' in body ? 'Responsável principal atualizado.' : 'Parentesco atualizado.',
          );
          void invalidate();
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
          setNotice(`Convite ${result.resent ? 'reenviado' : 'enviado'} para ${result.email}.`);
          void invalidate();
        },
      },
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {canManage && (
        <div className="flex flex-col sm:flex-row">
          <Button
            type="button"
            onClick={() => {
              startAction();
              setAdding(true);
            }}
          >
            Adicionar responsável
          </Button>
        </div>
      )}
      {failure !== null && (
        <p role="alert" className="text-sm font-medium text-danger">
          {messageForError(failure, ATHLETE_ERROR_CODES, GENERIC_ATHLETE_ERROR)}
        </p>
      )}
      {notice && (
        <p role="status" className="text-sm font-medium">
          {notice}
        </p>
      )}
      {rows.length === 0 ? (
        <p className="text-muted-foreground">Nenhum responsável vinculado.</p>
      ) : (
        <ul aria-label="Responsáveis" className="flex flex-col gap-3">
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
            setNotice(
              result.match === 'existing'
                ? 'Esta pessoa já estava cadastrada: o vínculo foi criado com os dados que já existiam.'
                : 'Responsável adicionado.',
            );
            void invalidate();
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
            setNotice('Contato atualizado.');
            void invalidate();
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
            setNotice('Responsável removido.');
            void invalidate();
          }}
        />
      )}
    </div>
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
            <Button type="button" variant="outline" disabled={busy} onClick={onMakePrimary}>
              Tornar principal
            </Button>
          )}
          {canInvite && (
            <Button type="button" variant="outline" disabled={busy} onClick={onInvite}>
              {guardian.loginStatus === 'invited' ? 'Reenviar convite' : 'Enviar convite'}
            </Button>
          )}
          <Button type="button" variant="outline" disabled={busy} onClick={onEditContact}>
            Editar contato
          </Button>
          <Button type="button" variant="outline" disabled={busy} onClick={onRemove}>
            Remover
          </Button>
        </div>
      )}
    </li>
  );
}
