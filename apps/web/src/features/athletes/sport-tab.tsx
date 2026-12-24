import {
  postApiAthletesByIdModalitiesByModalityIdEndMutation,
  postApiAthletesByIdModalitiesMutation,
  putApiAthletesByIdLevelMutation,
  putApiAthletesByIdStatusMutation,
  type AthleteProfile,
} from '@escolinha/api-client';
import { athleteStatusLabels, ATHLETE_STATUSES, type AthleteStatus } from '@escolinha/shared';
import { useMutation } from '@tanstack/react-query';
import { useState, type FormEvent, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { toast } from '@/components/ui/sonner';
import { messageForError } from '@/features/auth/api-error';
import { formatDay } from '@/lib/format-day';
import { modalityOptionLabels, useAthleteCatalogs, useInvalidateAthletes } from './hooks';
import { ATHLETE_ERROR_CODES, GENERIC_ATHLETE_ERROR } from './labels';
import { StatusBadge } from './status-badge';

function ErrorLine({ error }: { error: unknown }) {
  return (
    <p role="alert" className="text-sm font-medium text-danger">
      {messageForError(error, ATHLETE_ERROR_CODES, GENERIC_ATHLETE_ERROR)}
    </p>
  );
}

function DialogActions({
  pending,
  submit,
  onCancel,
}: {
  pending: boolean;
  submit: string;
  onCancel: () => void;
}) {
  return (
    <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
      <Button type="button" variant="secondary" onClick={onCancel}>
        Cancelar
      </Button>
      <Button type="submit" disabled={pending}>
        {pending ? 'Salvando…' : submit}
      </Button>
    </div>
  );
}

function LevelDialog({ profile, onClose }: { profile: AthleteProfile; onClose: () => void }) {
  const { levels } = useAthleteCatalogs();
  const invalidate = useInvalidateAthletes();
  const [levelId, setLevelId] = useState(profile.technicalLevel?.id ?? '');
  const save = useMutation({
    ...putApiAthletesByIdLevelMutation(),
    onSuccess: () => void invalidate(),
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    if (levelId === '') return;
    save.mutate(
      { path: { id: profile.id }, body: { technicalLevelId: levelId } },
      {
        onSuccess: () => {
          onClose();
        },
      },
    );
  }

  return (
    <Dialog title="Alterar nível técnico" onClose={onClose}>
      <form noValidate onSubmit={submit} className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <Label htmlFor="athlete-new-level">Novo nível</Label>
          <Select
            id="athlete-new-level"
            value={levelId}
            onChange={(event) => setLevelId(event.target.value)}
          >
            <option value="">Selecione</option>
            {(levels.data ?? []).map((level) => (
              <option key={level.id} value={level.id}>
                {level.name}
              </option>
            ))}
          </Select>
        </div>
        {save.isError && <ErrorLine error={save.error} />}
        <DialogActions
          pending={save.isPending || levelId === ''}
          submit="Salvar nível"
          onCancel={onClose}
        />
      </form>
    </Dialog>
  );
}

function StatusDialog({ profile, onClose }: { profile: AthleteProfile; onClose: () => void }) {
  const invalidate = useInvalidateAthletes();
  const [status, setStatus] = useState<AthleteStatus>(profile.status);
  const save = useMutation({
    ...putApiAthletesByIdStatusMutation(),
    onSuccess: () => void invalidate(),
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    save.mutate(
      { path: { id: profile.id }, body: { status } },
      {
        onSuccess: () => {
          onClose();
        },
      },
    );
  }

  return (
    <Dialog title="Alterar situação" onClose={onClose}>
      <form noValidate onSubmit={submit} className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <Label htmlFor="athlete-new-status">Nova situação</Label>
          <Select
            id="athlete-new-status"
            value={status}
            onChange={(event) => setStatus(event.target.value as AthleteStatus)}
          >
            {ATHLETE_STATUSES.map((value) => (
              <option key={value} value={value}>
                {athleteStatusLabels[value]}
              </option>
            ))}
          </Select>
          {status === 'inactive' && (
            <p className="text-sm text-muted-foreground">
              Ao inativar, a data de saída do atleta passa a ser hoje.
            </p>
          )}
        </div>
        {save.isError && <ErrorLine error={save.error} />}
        <DialogActions pending={save.isPending} submit="Salvar situação" onCancel={onClose} />
      </form>
    </Dialog>
  );
}

function EndModalityDialog({
  athleteId,
  modality,
  onClose,
}: {
  athleteId: string;
  modality: AthleteProfile['modalities'][number];
  onClose: () => void;
}) {
  const invalidate = useInvalidateAthletes();
  const end = useMutation({
    ...postApiAthletesByIdModalitiesByModalityIdEndMutation(),
    onSuccess: () => void invalidate(),
  });

  return (
    <Dialog role="alertdialog" title={`Encerrar ${modality.name}?`} onClose={onClose}>
      <div className="flex flex-col gap-4">
        <p className="text-sm">
          A modalidade fica encerrada a partir de hoje e continua no histórico do atleta.
        </p>
        {end.isError && <ErrorLine error={end.error} />}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button
            type="button"
            disabled={end.isPending}
            onClick={() =>
              end.mutate(
                { path: { id: athleteId, modalityId: modality.id } },
                {
                  onSuccess: () => {
                    onClose();
                  },
                },
              )
            }
          >
            {end.isPending ? 'Encerrando…' : 'Encerrar modalidade'}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

function AddModality({ profile }: { profile: AthleteProfile }) {
  const { modalities } = useAthleteCatalogs();
  const invalidate = useInvalidateAthletes();
  const [modalityId, setModalityId] = useState('');
  const add = useMutation({
    ...postApiAthletesByIdModalitiesMutation(),
    onSuccess: () => void invalidate(),
    onError: (error) =>
      toast.error(messageForError(error, ATHLETE_ERROR_CODES, GENERIC_ATHLETE_ERROR)),
  });
  const active = new Set(profile.modalities.map((modality) => modality.id));
  const options = modalityOptionLabels(modalities.data ?? []).filter(
    (option) => !active.has(option.id),
  );

  function submit(event: FormEvent) {
    event.preventDefault();
    if (modalityId === '') return;
    add.mutate(
      { path: { id: profile.id }, body: { modalityId } },
      {
        onSuccess: () => {
          setModalityId('');
        },
      },
    );
  }

  return (
    <form noValidate onSubmit={submit} className="flex flex-col gap-2">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <Label htmlFor="athlete-add-modality">Adicionar modalidade</Label>
          <Select
            id="athlete-add-modality"
            value={modalityId}
            onChange={(event) => setModalityId(event.target.value)}
          >
            <option value="">Selecione</option>
            {options.map((option) => (
              <option key={option.id} value={option.id}>
                {option.label}
              </option>
            ))}
          </Select>
        </div>
        <Button type="submit" disabled={add.isPending || modalityId === ''}>
          Adicionar
        </Button>
      </div>
    </form>
  );
}

function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Card className="flex flex-col gap-2">
      <h3 className="text-base font-semibold">{title}</h3>
      {children}
    </Card>
  );
}

/**
 * The "Esporte" tab: the computed category, the technical level, the modalities and the status.
 * Changing them is for management and admin (`canManage`); everyone else only reads.
 */
export function SportTab({ profile, canManage }: { profile: AthleteProfile; canManage: boolean }) {
  const [dialog, setDialog] = useState<'level' | 'status' | null>(null);
  const [ending, setEnding] = useState<AthleteProfile['modalities'][number] | null>(null);

  return (
    <div className="grid items-start gap-4 xl:grid-cols-2">
      <Block title="Categoria">
        {profile.category ? (
          <>
            <p className="text-lg font-semibold">{profile.category.name}</p>
            <p className="text-sm text-muted-foreground">Calculada pela data de nascimento.</p>
          </>
        ) : (
          <p className="text-muted-foreground">Nenhuma categoria para esta idade.</p>
        )}
      </Block>
      <Block title="Nível técnico">
        {profile.technicalLevel ? (
          <p className="text-lg font-semibold">{profile.technicalLevel.name}</p>
        ) : (
          <p className="text-muted-foreground">Nenhum nível definido.</p>
        )}
        {canManage && (
          <div>
            <Button type="button" variant="secondary" onClick={() => setDialog('level')}>
              Alterar nível
            </Button>
          </div>
        )}
      </Block>
      <Block title="Modalidades">
        {profile.modalities.length === 0 ? (
          <p className="text-muted-foreground">Nenhuma modalidade ativa.</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {profile.modalities.map((modality) => (
              <li key={modality.id} className="flex items-center justify-between gap-3">
                <div className="flex min-w-0 flex-col">
                  <span className="break-words font-medium">{modality.name}</span>
                  <span className="text-sm text-muted-foreground">
                    desde {formatDay(modality.startedAt)}
                  </span>
                </div>
                {canManage && (
                  <Button
                    type="button"
                    variant="secondary"
                    aria-label={`Encerrar ${modality.name}`}
                    onClick={() => setEnding(modality)}
                  >
                    Encerrar
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
        {canManage && <AddModality profile={profile} />}
      </Block>
      <Block title="Situação">
        <div className="flex flex-wrap items-center gap-3">
          <StatusBadge status={profile.status} />
          {profile.leftAt && (
            <span className="text-sm text-muted-foreground">
              Saiu em {formatDay(profile.leftAt)}
            </span>
          )}
        </div>
        {canManage && (
          <div>
            <Button type="button" variant="secondary" onClick={() => setDialog('status')}>
              Alterar situação
            </Button>
          </div>
        )}
      </Block>
      {dialog === 'level' && <LevelDialog profile={profile} onClose={() => setDialog(null)} />}
      {dialog === 'status' && <StatusDialog profile={profile} onClose={() => setDialog(null)} />}
      {ending && (
        <EndModalityDialog
          athleteId={profile.id}
          modality={ending}
          onClose={() => setEnding(null)}
        />
      )}
    </div>
  );
}
