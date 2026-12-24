import {
  patchApiTrainingsByIdMutation,
  postApiTrainingsMutation,
  putApiTrainingsByIdContentMutation,
  type Training,
} from '@escolinha/api-client';
import {
  TRAINING_MODES,
  trainingContentSchema,
  trainingModeLabels,
  type TrainingMode,
} from '@escolinha/shared';
import { useMutation } from '@tanstack/react-query';
import { useId, useState, type FormEvent, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Page, PageColumns } from '@/components/ui/page';
import { toast } from '@/components/ui/sonner';
import { BlocksEditor } from './blocks-editor';
import { BlocksView } from './blocks-view';
import { DeleteTraining } from './delete-training';
import { DuplicateButton } from './duplicate-button';
import {
  contentBody,
  editorStateFromTraining,
  emptyEditorState,
  fieldsBody,
  type EditorState,
} from './editor-state';
import { FormField, TEXTAREA_CLASS } from './form-parts';
import { BACK_TO_TRAININGS, saveErrorMessage } from './labels';
import { LockedDisciplineField } from './locked-discipline-field';
import { PdfPanel } from './pdf-panel';
import { useInvalidateTrainings } from './use-invalidate-trainings';

const TITLE_REQUIRED = 'Informe o título do treino.';
const INVALID_CONTENT = 'Revise os itens do treino: há dados inválidos.';

/** Shown to whoever may edit a training that already has answers (M5-D6). */
function LockedNotice({ trainingId, canDuplicate }: { trainingId: string; canDuplicate: boolean }) {
  return (
    <section
      aria-label="Treino com respostas"
      className="flex flex-col items-start gap-3 rounded-lg border border-accent bg-accent/30 p-4 text-sm"
    >
      <p>
        Este treino já tem respostas dos atletas, por isso os blocos e o PDF não podem mais ser
        alterados. Título, objetivo, observações e a prova de cada exercício continuam editáveis.
      </p>
      {canDuplicate ? (
        <DuplicateButton trainingId={trainingId} label="Duplicar para editar" />
      ) : (
        <p>Um(a) treinador(a) pode duplicar este treino para editar o conteúdo.</p>
      )}
    </section>
  );
}

/**
 * The form of a new training (`training` is `null`) or of one the actor may edit. The form keeps
 * its own copy of the fields and blocks; it is built once per training, so a refetch (after a
 * PDF upload, say) never overwrites what the coach is typing.
 */
export function TrainingEditor({
  training,
  canDuplicate,
  canDelete,
  actions,
  scheduled,
}: {
  training: Training | null;
  canDuplicate: boolean;
  canDelete: boolean;
  /** The actions of the title row, outside the form. */
  actions?: ReactNode;
  /** Where this training is already scheduled, after the form. */
  scheduled?: ReactNode;
}) {
  const baseId = useId();
  const navigate = useNavigate();
  const invalidate = useInvalidateTrainings();
  const [state, setState] = useState<EditorState>(() =>
    training ? editorStateFromTraining(training) : emptyEditorState(),
  );
  const [titleError, setTitleError] = useState<string | undefined>();
  const [problem, setProblem] = useState<string | null>(null);
  const create = useMutation(postApiTrainingsMutation());
  const patch = useMutation(patchApiTrainingsByIdMutation());
  const replaceContent = useMutation(putApiTrainingsByIdContentMutation());

  const locked = training?.locked ?? false;
  const saving = create.isPending || patch.isPending || replaceContent.isPending;
  // After the first answer the server's content is the truth; the form's copy is not shown.
  const mode: TrainingMode = locked && training ? training.mode : state.mode;

  const change = (patchState: Partial<EditorState>) => {
    setState((current) => ({ ...current, ...patchState }));
  };

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setProblem(null);
    const fields = fieldsBody(state);
    if (fields.title === '') {
      setTitleError(TITLE_REQUIRED);
      return;
    }
    setTitleError(undefined);
    const content = contentBody(state);
    if (!locked && !trainingContentSchema.safeParse(content).success) {
      setProblem(INVALID_CONTENT);
      return;
    }
    try {
      if (training === null) {
        const created = await create.mutateAsync({ body: { ...fields, ...content } });
        void invalidate();
        await navigate(`/treinos/${created.id}`);
        return;
      }
      await patch.mutateAsync({ path: { id: training.id }, body: fields });
      // Title, goal and notes stay editable after the first answer; the content does not.
      if (!locked) await replaceContent.mutateAsync({ path: { id: training.id }, body: content });
      toast.success('Treino salvo.');
    } catch (error) {
      toast.error(saveErrorMessage(error));
    } finally {
      // Also after a refusal: a 409 means the training got answers, and the screen must show it.
      void invalidate();
    }
  }

  return (
    <Page
      title={training ? 'Editar treino' : 'Novo treino'}
      back={BACK_TO_TRAININGS}
      actions={actions}
      width="form"
    >
      {training && locked && <LockedNotice trainingId={training.id} canDuplicate={canDuplicate} />}
      <form
        aria-label="Treino"
        noValidate
        onSubmit={(event) => void submit(event)}
        className="flex flex-col gap-4"
      >
        <PageColumns>
          <div className="flex min-w-0 flex-col gap-4">
            <FormField id={`${baseId}-title`} label="Título" error={titleError}>
              {(describedBy) => (
                <Input
                  id={`${baseId}-title`}
                  maxLength={200}
                  autoComplete="off"
                  aria-invalid={titleError ? true : undefined}
                  aria-describedby={describedBy}
                  value={state.title}
                  onChange={(event) => change({ title: event.target.value })}
                />
              )}
            </FormField>
            <FormField id={`${baseId}-goal`} label="Objetivo">
              {(describedBy) => (
                <textarea
                  id={`${baseId}-goal`}
                  rows={2}
                  maxLength={2000}
                  className={TEXTAREA_CLASS}
                  aria-describedby={describedBy}
                  value={state.goal}
                  onChange={(event) => change({ goal: event.target.value })}
                />
              )}
            </FormField>
            <FormField id={`${baseId}-notes`} label="Observações">
              {(describedBy) => (
                <textarea
                  id={`${baseId}-notes`}
                  rows={3}
                  maxLength={4000}
                  className={TEXTAREA_CLASS}
                  aria-describedby={describedBy}
                  value={state.notes}
                  onChange={(event) => change({ notes: event.target.value })}
                />
              )}
            </FormField>

            {!locked && (
              <fieldset className="flex flex-col gap-1">
                <legend className="mb-1 text-sm font-medium">Tipo de treino</legend>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {TRAINING_MODES.map((value) => (
                    <label
                      key={value}
                      className="flex min-h-11 items-center gap-3 rounded-md border border-border px-3 text-sm font-medium has-[:checked]:border-primary has-[:checked]:bg-muted"
                    >
                      <input
                        type="radio"
                        name={`${baseId}-mode`}
                        className="size-5 accent-primary"
                        checked={state.mode === value}
                        onChange={() => change({ mode: value })}
                      />
                      {trainingModeLabels[value]}
                    </label>
                  ))}
                </div>
              </fieldset>
            )}
          </div>
          <section className="flex min-w-0 flex-col gap-3">
            <h2 className="text-lg font-semibold">Conteúdo</h2>
            {mode === 'pdf' ? (
              <PdfPanel
                trainingId={training?.id ?? null}
                pdf={training?.pdf ?? null}
                canUpload={!locked}
                modeUnsaved={training !== null && training.mode !== mode}
              />
            ) : locked && training ? (
              <BlocksView
                blocks={training.blocks}
                itemFooter={(item) => (
                  <LockedDisciplineField trainingId={training.id} item={item} />
                )}
              />
            ) : (
              <BlocksEditor blocks={state.blocks} onChange={(blocks) => change({ blocks })} />
            )}
          </section>
        </PageColumns>

        {problem && (
          <p role="alert" className="text-sm font-medium text-danger">
            {problem}
          </p>
        )}
        <div className="flex flex-col gap-2 sm:flex-row">
          <Button type="submit" disabled={saving} className="sm:min-w-40">
            {saving ? 'Salvando…' : training ? 'Salvar treino' : 'Criar treino'}
          </Button>
        </div>
      </form>
      {training && !locked && canDuplicate && <DuplicateButton trainingId={training.id} />}
      {training && canDelete && <DeleteTraining training={training} />}
      {scheduled}
    </Page>
  );
}
