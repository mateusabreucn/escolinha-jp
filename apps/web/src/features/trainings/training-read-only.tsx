import type { Training } from '@escolinha/api-client';
import { trainingModeLabels } from '@escolinha/shared';
import type { ReactNode } from 'react';
import { Page, PageColumns } from '@/components/ui/page';
import { BlocksView } from './blocks-view';
import { DuplicateButton } from './duplicate-button';
import { BACK_TO_TRAININGS } from './labels';
import { PdfPanel } from './pdf-panel';

/**
 * A training the actor may read but not change (another coach's): the content as text and, for a
 * coach, "Duplicar" to start from a copy of their own.
 */
export function TrainingReadOnly({
  training,
  canDuplicate,
  actions,
  scheduled,
}: {
  training: Training;
  canDuplicate: boolean;
  actions?: ReactNode;
  /** Where this training is already scheduled. */
  scheduled?: ReactNode;
}) {
  return (
    <Page
      title={training.title}
      back={BACK_TO_TRAININGS}
      description={
        <>
          <span>Treinador(a): </span>
          <span className="font-medium text-foreground">{training.owner.name}</span>
          {' · '}
          <span>{trainingModeLabels[training.mode]}</span>
        </>
      }
      actions={
        <>
          {canDuplicate && <DuplicateButton trainingId={training.id} />}
          {actions}
        </>
      }
    >
      <PageColumns variant="aside">
        <div className="flex min-w-0 flex-col gap-4">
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
        </div>
        {scheduled}
      </PageColumns>
    </Page>
  );
}
