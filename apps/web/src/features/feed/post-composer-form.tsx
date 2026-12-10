import {
  deleteApiPostsByIdImagesByFileIdMutation,
  getApiPostsByIdQueryKey,
  getApiPostsInfiniteQueryKey,
  getApiPostsQueryKey,
  patchApiPostsByIdMutation,
  postApiPostsMutation,
  putApiPostsByIdImagesMutation,
  type PostDetail,
} from '@escolinha/api-client';
import {
  POST_BODY_MAX_LENGTH,
  POST_TITLE_MAX_LENGTH,
  postTypeLabels,
  type PostTarget,
  type PostType,
} from '@escolinha/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useId, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useBlocker, useNavigate } from 'react-router';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { useCurrentActor } from '@/features/auth/use-current-actor';
import { FormError } from '@/features/groups/ui-parts';
import { canPinPost, canTargetAllOrRoles } from './access';
import {
  COMMENTS_OPEN_LABEL,
  feedErrorMessage,
  IMAGE_REMOVE_ERROR,
  IMAGE_UPLOAD_ERROR,
  IMPORTANT_LABEL,
  MARKDOWN_HELP,
  PIN_TOP_LABEL,
  POST_SAVE_ERROR,
  PREVIEW_EMPTY_HINT,
} from './labels';
import { MarkdownView } from './markdown-view';
import {
  changesBetweenPosts,
  COMPOSER_POST_TYPES,
  createBodyOf,
  EMPTY_POST_VALUES,
  validatePostForm,
  valuesOfPost,
  type PostFormErrors,
  type PostFormValues,
} from './post-form-values';
import {
  createPreviewUrl,
  PostImageUploader,
  revokePreviewUrl,
  type ExistingImageState,
  type QueuedImage,
} from './post-image-uploader';
import { TargetsPicker } from './targets-picker';

const TEXTAREA_CLASS =
  'min-h-36 w-full rounded-md border border-border bg-background px-3 py-2 text-base focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring';

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <fieldset className="flex min-w-0 flex-col gap-4 rounded-lg border border-border p-4">
      <legend className="px-1 text-lg font-semibold">{title}</legend>
      {children}
    </fieldset>
  );
}

export function PostComposerForm({ post }: { post?: PostDetail }) {
  const isEdit = post !== undefined;
  const id = useId();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { actor } = useCurrentActor();

  const allowPin = canPinPost(actor);
  const allowAllOrRoles = canTargetAllOrRoles(actor);

  const [savedBaseline, setSavedBaseline] = useState<PostFormValues>(() =>
    post ? valuesOfPost(post) : EMPTY_POST_VALUES,
  );
  const [values, setValues] = useState<PostFormValues>(savedBaseline);
  const [errors, setErrors] = useState<PostFormErrors>({});
  const [problem, setProblem] = useState<string | null>(null);

  // Track a newly created post ID so retrying a failed image upload never creates a duplicate post.
  const [createdPostId, setCreatedPostId] = useState<string | null>(post?.id ?? null);
  const [existingImages, setExistingImages] = useState<ExistingImageState[]>(() =>
    (post?.images ?? []).map((item) => ({ item, removing: false, error: null })),
  );
  const [queuedImages, setQueuedImages] = useState<QueuedImage[]>([]);
  const [pickerError, setPickerError] = useState<string | null>(null);
  const [uploadingBatch, setUploadingBatch] = useState(false);

  const savedBaselineRef = useRef<PostFormValues>(savedBaseline);
  savedBaselineRef.current = savedBaseline;

  const valuesRef = useRef<PostFormValues>(values);
  valuesRef.current = values;

  const existingImagesRef = useRef<ExistingImageState[]>(existingImages);
  existingImagesRef.current = existingImages;

  const queuedRef = useRef<QueuedImage[]>(queuedImages);
  queuedRef.current = queuedImages;

  const allowLeaveRef = useRef(false);
  const leftRef = useRef(false);
  const nextLocalIdRef = useRef(1);

  const createMutation = useMutation(postApiPostsMutation());
  const updateMutation = useMutation(patchApiPostsByIdMutation());
  const uploadImageMutation = useMutation(putApiPostsByIdImagesMutation());
  const deleteImageMutation = useMutation(deleteApiPostsByIdImagesByFileIdMutation());

  // Clean up object URLs and mark unmounted so in-flight uploads never navigate after leaving.
  useEffect(() => {
    leftRef.current = false;
    return () => {
      leftRef.current = true;
      for (const img of queuedRef.current) {
        revokePreviewUrl(img.previewUrl);
      }
    };
  }, []);

  const hasFormDiff = useMemo(
    () => Object.keys(changesBetweenPosts(savedBaseline, values, { canPin: allowPin })).length > 0,
    [allowPin, savedBaseline, values],
  );
  const hasPendingImages = useMemo(
    () => queuedImages.some((img) => img.status !== 'uploaded'),
    [queuedImages],
  );
  const isDirty = (hasFormDiff || hasPendingImages) && !allowLeaveRef.current;

  // Browser tab close / reload guard.
  useEffect(() => {
    if (!isDirty) return;
    function onBeforeUnload(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = '';
    }
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [isDirty]);

  // In-app navigation guard.
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      isDirty && !allowLeaveRef.current && currentLocation.pathname !== nextLocation.pathname,
  );

  const busy = createMutation.isPending || updateMutation.isPending || uploadingBatch;

  async function invalidateFeedQueries(postId: string) {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: getApiPostsQueryKey() }),
      queryClient.invalidateQueries({ queryKey: getApiPostsInfiniteQueryKey() }),
      queryClient.invalidateQueries({
        queryKey: getApiPostsByIdQueryKey({ path: { id: postId } }),
      }),
    ]);
  }

  function finishAndLeave(postId: string) {
    if (leftRef.current) return;
    allowLeaveRef.current = true;
    void invalidateFeedQueries(postId);
    void navigate('/mural');
  }

  function getExistingBasePosition(): number {
    const items = existingImagesRef.current;
    if (items.length === 0) return 0;
    return Math.max(...items.map((entry) => entry.item.position)) + 1;
  }

  async function uploadSingleImage(
    postId: string,
    img: QueuedImage,
    position: number,
  ): Promise<boolean> {
    if (leftRef.current) return false;
    setQueuedImages((current) =>
      current.map((item) =>
        item.localId === img.localId ? { ...item, status: 'uploading', error: null } : item,
      ),
    );
    try {
      const caption = img.caption.trim();
      await uploadImageMutation.mutateAsync({
        path: { id: postId },
        body: {
          ...(caption.length > 0 ? { caption } : {}),
          position,
          file: img.file,
        },
      });
      if (!leftRef.current) {
        setQueuedImages((current) =>
          current.map((item) =>
            item.localId === img.localId ? { ...item, status: 'uploaded', error: null } : item,
          ),
        );
      }
      return true;
    } catch (error) {
      if (!leftRef.current) {
        const message = feedErrorMessage(error, IMAGE_UPLOAD_ERROR);
        setQueuedImages((current) =>
          current.map((item) =>
            item.localId === img.localId ? { ...item, status: 'error', error: message } : item,
          ),
        );
      }
      return false;
    }
  }

  async function uploadPendingImages(postId: string): Promise<boolean> {
    const basePosition = getExistingBasePosition();
    const toUpload = queuedRef.current
      .map((img, index) => ({ img, index }))
      .filter(({ img }) => img.status !== 'uploaded');
    if (toUpload.length === 0) return true;

    setUploadingBatch(true);
    let allOk = true;
    for (const { img, index } of toUpload) {
      if (leftRef.current) {
        allOk = false;
        break;
      }
      const ok = await uploadSingleImage(postId, img, basePosition + index);
      if (!ok) {
        allOk = false;
      }
    }
    if (!leftRef.current) {
      setUploadingBatch(false);
    }
    return allOk;
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setProblem(null);

    const validationErrors = validatePostForm(values);
    setErrors(validationErrors);
    if (Object.keys(validationErrors).length > 0) return;

    let targetPostId = createdPostId;

    if (!isEdit && !targetPostId) {
      try {
        const created = await createMutation.mutateAsync({
          body: createBodyOf(values, { canPin: allowPin }),
        });
        if (leftRef.current) return;
        targetPostId = created.id;
        setCreatedPostId(created.id);
        setSavedBaseline(values);
        savedBaselineRef.current = values;
      } catch (error) {
        if (!leftRef.current) {
          setProblem(feedErrorMessage(error, POST_SAVE_ERROR));
        }
        return;
      }
    } else if (isEdit && targetPostId) {
      const changes = changesBetweenPosts(savedBaselineRef.current, values, { canPin: allowPin });
      if (Object.keys(changes).length > 0) {
        try {
          await updateMutation.mutateAsync({
            path: { id: targetPostId },
            body: changes,
          });
          if (leftRef.current) return;
          setSavedBaseline(values);
          savedBaselineRef.current = values;
        } catch (error) {
          if (!leftRef.current) {
            setProblem(feedErrorMessage(error, POST_SAVE_ERROR));
          }
          return;
        }
      }
    }

    if (!targetPostId) return;

    const allImagesOk = await uploadPendingImages(targetPostId);
    if (leftRef.current) return;

    const hasUnsavedFormChanges =
      Object.keys(
        changesBetweenPosts(savedBaselineRef.current, valuesRef.current, { canPin: allowPin }),
      ).length > 0;

    if (allImagesOk && !hasUnsavedFormChanges) {
      finishAndLeave(targetPostId);
    } else {
      void invalidateFeedQueries(targetPostId);
    }
  }

  function handleAddFile(file: File) {
    const localId = `img-${nextLocalIdRef.current++}`;
    const previewUrl = createPreviewUrl(file);
    setQueuedImages((current) => [
      ...current,
      {
        localId,
        file,
        previewUrl,
        caption: '',
        status: 'queued',
        error: null,
      },
    ]);
  }

  function handleCaptionChange(localId: string, caption: string) {
    setQueuedImages((current) =>
      current.map((item) => (item.localId === localId ? { ...item, caption } : item)),
    );
  }

  function handleMoveQueued(index: number, direction: -1 | 1) {
    setQueuedImages((current) => {
      const targetIndex = index + direction;
      if (targetIndex < 0 || targetIndex >= current.length) return current;
      const copy = [...current];
      const [moved] = copy.splice(index, 1);
      if (!moved) return current;
      copy.splice(targetIndex, 0, moved);
      return copy;
    });
  }

  function handleRemoveQueued(localId: string) {
    setPickerError(null);
    setQueuedImages((current) => {
      const target = current.find((item) => item.localId === localId);
      if (target) revokePreviewUrl(target.previewUrl);
      return current.filter((item) => item.localId !== localId);
    });
  }

  async function handleRetryQueued(localId: string) {
    if (!createdPostId) return;
    const index = queuedRef.current.findIndex((item) => item.localId === localId);
    const target = index >= 0 ? queuedRef.current[index] : undefined;
    if (!target) return;

    setUploadingBatch(true);
    const position = getExistingBasePosition() + index;
    const ok = await uploadSingleImage(createdPostId, target, position);
    if (leftRef.current) return;
    setUploadingBatch(false);

    if (ok) {
      const stillPending = queuedRef.current.some(
        (item) => item.localId !== localId && item.status !== 'uploaded',
      );
      const hasUnsavedFormChanges =
        Object.keys(
          changesBetweenPosts(savedBaselineRef.current, valuesRef.current, { canPin: allowPin }),
        ).length > 0;
      if (!stillPending && !hasUnsavedFormChanges) {
        finishAndLeave(createdPostId);
      } else {
        void invalidateFeedQueries(createdPostId);
      }
    }
  }

  async function handleRemoveExisting(fileId: string) {
    if (!createdPostId) return;
    setExistingImages((current) =>
      current.map((entry) =>
        entry.item.fileId === fileId ? { ...entry, removing: true, error: null } : entry,
      ),
    );
    try {
      await deleteImageMutation.mutateAsync({
        path: { id: createdPostId, fileId },
      });
      setExistingImages((current) => current.filter((entry) => entry.item.fileId !== fileId));
      void queryClient.invalidateQueries({
        queryKey: getApiPostsByIdQueryKey({ path: { id: createdPostId } }),
      });
    } catch (error) {
      const message = feedErrorMessage(error, IMAGE_REMOVE_ERROR);
      setExistingImages((current) =>
        current.map((entry) =>
          entry.item.fileId === fileId ? { ...entry, removing: false, error: message } : entry,
        ),
      );
    }
  }

  const typeId = `${id}-type`;
  const titleId = `${id}-title`;
  const titleErrorId = `${id}-title-error`;
  const bodyId = `${id}-body`;
  const bodyHelpId = `${id}-body-help`;
  const bodyErrorId = `${id}-body-error`;
  const previewHeadingId = `${id}-preview-heading`;

  const hasFailedUploadsAfterCreate =
    !isEdit && createdPostId !== null && queuedImages.some((img) => img.status === 'error');

  return (
    <>
      <form
        noValidate
        onSubmit={(event) => void handleSubmit(event)}
        className="flex flex-col gap-6"
      >
        <Section title="Conteúdo">
          <div className="flex min-w-0 flex-col gap-1">
            {isEdit ? (
              <>
                <span className="text-sm font-medium text-foreground">Tipo</span>
                <p className="flex min-h-11 items-center rounded-md border border-border bg-muted px-3 text-base text-foreground">
                  {postTypeLabels[values.type]}
                </p>
              </>
            ) : (
              <>
                <Label htmlFor={typeId}>Tipo</Label>
                <Select
                  id={typeId}
                  value={values.type}
                  disabled={busy || createdPostId !== null}
                  onChange={(event) => {
                    const nextType = event.currentTarget.value as PostType;
                    setValues((current) => ({
                      ...current,
                      type: nextType,
                    }));
                  }}
                >
                  {COMPOSER_POST_TYPES.map((typeOption) => (
                    <option key={typeOption} value={typeOption}>
                      {postTypeLabels[typeOption]}
                    </option>
                  ))}
                </Select>
              </>
            )}
          </div>

          <div className="flex min-w-0 flex-col gap-1">
            <Label htmlFor={titleId}>Título</Label>
            <Input
              id={titleId}
              value={values.title}
              maxLength={POST_TITLE_MAX_LENGTH}
              disabled={busy || (!isEdit && createdPostId !== null)}
              aria-invalid={errors.title ? true : undefined}
              aria-describedby={errors.title ? titleErrorId : undefined}
              onChange={(event) => {
                const next = event.currentTarget.value;
                setValues((current) => ({ ...current, title: next }));
                if (errors.title) setErrors((current) => ({ ...current, title: undefined }));
              }}
            />
            {errors.title && (
              <p id={titleErrorId} className="text-sm font-medium text-danger">
                {errors.title}
              </p>
            )}
          </div>

          <div className="flex min-w-0 flex-col gap-1">
            <Label htmlFor={bodyId}>Texto</Label>
            <textarea
              id={bodyId}
              value={values.body}
              maxLength={POST_BODY_MAX_LENGTH}
              disabled={busy || (!isEdit && createdPostId !== null)}
              aria-invalid={errors.body ? true : undefined}
              aria-describedby={errors.body ? `${bodyHelpId} ${bodyErrorId}` : bodyHelpId}
              className={TEXTAREA_CLASS}
              onChange={(event) => {
                const next = event.currentTarget.value;
                setValues((current) => ({ ...current, body: next }));
                if (errors.body) setErrors((current) => ({ ...current, body: undefined }));
              }}
            />
            <p id={bodyHelpId} className="text-sm text-muted-foreground">
              {MARKDOWN_HELP}
            </p>
            {errors.body && (
              <p id={bodyErrorId} className="text-sm font-medium text-danger">
                {errors.body}
              </p>
            )}
          </div>

          <section
            aria-labelledby={previewHeadingId}
            className="flex min-w-0 flex-col gap-2 rounded-md border border-border bg-muted/40 p-3"
          >
            <h2 id={previewHeadingId} className="text-sm font-semibold text-foreground">
              Pré-visualização
            </h2>
            {values.body.trim().length > 0 ? (
              <MarkdownView text={values.body} />
            ) : (
              <p className="text-sm text-muted-foreground">{PREVIEW_EMPTY_HINT}</p>
            )}
          </section>
        </Section>

        <Section title="Destinos">
          <TargetsPicker
            value={values.targets}
            onChange={(nextTargets: PostTarget[]) => {
              setValues((current) => ({ ...current, targets: nextTargets }));
              if (errors.targets) setErrors((current) => ({ ...current, targets: undefined }));
            }}
            canTargetAllOrRoles={allowAllOrRoles}
            initialTargets={post?.targets ?? undefined}
            error={errors.targets}
            disabled={busy || (!isEdit && createdPostId !== null)}
          />
        </Section>

        <Section title="Opções">
          <label className="flex min-h-11 items-center gap-3 text-base">
            <input
              type="checkbox"
              checked={values.important}
              disabled={busy || (!isEdit && createdPostId !== null)}
              onChange={(event) => {
                const checked = event.currentTarget.checked;
                setValues((current) => ({ ...current, important: checked }));
              }}
              className="size-5 shrink-0 accent-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            />
            <span>{IMPORTANT_LABEL}</span>
          </label>

          {allowPin && (
            <label className="flex min-h-11 items-center gap-3 text-base">
              <input
                type="checkbox"
                checked={values.pinned}
                disabled={busy || (!isEdit && createdPostId !== null)}
                onChange={(event) => {
                  const checked = event.currentTarget.checked;
                  setValues((current) => ({ ...current, pinned: checked }));
                }}
                className="size-5 shrink-0 accent-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              />
              <span>{PIN_TOP_LABEL}</span>
            </label>
          )}

          <label className="flex min-h-11 items-center gap-3 text-base">
            <input
              type="checkbox"
              checked={values.commentsOpen}
              disabled={busy || (!isEdit && createdPostId !== null)}
              onChange={(event) => {
                const checked = event.currentTarget.checked;
                setValues((current) => ({ ...current, commentsOpen: checked }));
              }}
              className="size-5 shrink-0 accent-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            />
            <span>{COMMENTS_OPEN_LABEL}</span>
          </label>
        </Section>

        <Section title="Imagens">
          <PostImageUploader
            postId={createdPostId ?? undefined}
            existingImages={existingImages}
            queuedImages={queuedImages}
            pickerError={pickerError}
            disabled={busy}
            onAddFile={handleAddFile}
            onPickerError={setPickerError}
            onCaptionChange={handleCaptionChange}
            onMoveQueued={handleMoveQueued}
            onRemoveQueued={handleRemoveQueued}
            onRetryQueued={(localId) => void handleRetryQueued(localId)}
            onRemoveExisting={(fileId) => void handleRemoveExisting(fileId)}
          />
        </Section>

        {problem && <FormError>{problem}</FormError>}

        {hasFailedUploadsAfterCreate && createdPostId && (
          <div className="flex flex-col gap-2 rounded-md border border-border bg-muted p-3">
            <p className="text-sm text-foreground">
              A publicação foi criada, mas algumas imagens não foram enviadas. Tente enviar
              novamente acima ou continue para o mural.
            </p>
            <Button
              type="button"
              variant="outline"
              className="self-start"
              onClick={() => finishAndLeave(createdPostId)}
            >
              Ir para o mural
            </Button>
          </div>
        )}

        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={() => void navigate('/mural')}
          >
            Cancelar
          </Button>
          {!hasFailedUploadsAfterCreate && (
            <Button type="submit" disabled={busy}>
              {busy ? 'Salvando…' : isEdit ? 'Salvar alterações' : 'Publicar'}
            </Button>
          )}
        </div>
      </form>

      {blocker.state === 'blocked' && (
        <Dialog title="Sair sem salvar?" role="alertdialog" onClose={() => blocker.reset()}>
          <div className="flex flex-col gap-4">
            <p className="text-sm text-foreground">
              Você tem alterações não salvas. Se sair agora, o texto e as imagens pendentes serão
              perdidos.
            </p>
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button type="button" variant="outline" onClick={() => blocker.reset()}>
                Continuar editando
              </Button>
              <Button
                type="button"
                onClick={() => {
                  leftRef.current = true;
                  blocker.proceed();
                }}
              >
                Sair sem salvar
              </Button>
            </div>
          </div>
        </Dialog>
      )}
    </>
  );
}
