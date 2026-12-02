import type { Training } from '@escolinha/api-client';
import { trainingModeLabels } from '@escolinha/shared';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { BlocksView } from './blocks-view';
import { DuplicateButton } from './duplicate-button';
import { PdfPanel } from './pdf-panel';

/**
 * A training the actor may read but not change (another coach's): the content as text and, for a
 * coach, "Duplicar" to start from a copy of their own.
 */
export function TrainingReadOnly({
  training,
  canDuplicate,
  actions,
}: {
  training: Training;
  canDuplicate: boolean;
  /** Shown under who owns the training. */
  actions?: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-4">
      <h1 className="break-words text-2xl font-semibold">{training.title}</h1>
      <p className="text-sm text-muted-foreground">
        <span>Treinador(a): </span>
        <span className="font-medium text-foreground">{training.owner.name}</span>
        {' · '}
        <span>{trainingModeLabels[training.mode]}</span>
      </p>
      {actions}
      {(training.goal || training.notes) && (
        <dl className="flex flex-col gap-3 text-sm">
          {training.goal && (
            <div className="flex flex-col gap-1">
              <dt className="font-medium">Objetivo</dt>
              <dd className="whitespace-pre-line break-words">{training.goal}</dd>
            </div>
          )}
          {training.notes && (
            <div className="flex flex-col gap-1">
              <dt className="font-medium">Observações</dt>
              <dd className="whitespace-pre-line break-words">{training.notes}</dd>
            </div>
          )}
        </dl>
      )}
      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">Conteúdo</h2>
        {training.mode === 'pdf' ? (
          <PdfPanel trainingId={training.id} pdf={training.pdf} canUpload={false} />
        ) : (
          <BlocksView blocks={training.blocks} />
        )}
      </section>
      <div className="flex flex-col gap-2 sm:flex-row">
        {canDuplicate && <DuplicateButton trainingId={training.id} />}
        <Link
          to="/treinos"
          className="flex min-h-11 items-center text-sm font-medium text-primary underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          Voltar aos treinos
        </Link>
      </div>
    </div>
  );
}
