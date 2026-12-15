import { putApiTrainingsByIdPdfMutation, type Training } from '@escolinha/api-client';
import { useMutation } from '@tanstack/react-query';
import { ExternalLink } from 'lucide-react';
import { useId, useState, type ChangeEvent } from 'react';
import { readApiError } from '@/features/auth/api-error';
import {
  MAX_PDF_BYTES,
  PDF_HINT,
  PDF_TOO_LARGE,
  formatFileSize,
  pdfErrorMessage,
  trainingPdfUrl,
} from './labels';
import { useInvalidateTrainings } from './use-invalidate-trainings';

/**
 * The PDF of a training in PDF mode: the saved file (opened through the API in a new tab) and,
 * for someone who may edit, the upload. The size is checked here before sending; the API stays
 * the authority on the type, which it reads from the content (M5-D15).
 */
export function PdfPanel({
  trainingId,
  pdf,
  canUpload,
  modeUnsaved = false,
}: {
  /** `null` while the training is not saved yet: the file needs a training to belong to. */
  trainingId: string | null;
  pdf: Training['pdf'];
  canUpload: boolean;
  /** The form is in PDF mode but the saved training is not: an upload would not save the mode. */
  modeUnsaved?: boolean;
}) {
  const inputId = useId();
  const hintId = useId();
  const [problem, setProblem] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const invalidate = useInvalidateTrainings();
  const upload = useMutation({
    ...putApiTrainingsByIdPdfMutation(),
    // Here and not on `mutate`: these run even when the editor left PDF mode while sending.
    onSuccess: () => void invalidate(),
    onError: (error) => {
      // The refusal after the first answer: reload so the lock notice appears.
      if (readApiError(error)?.code === 'training_has_feedback') void invalidate();
    },
  });

  function choose(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    // Cleared so choosing the same file again (after a refusal) still fires `change`.
    input.value = '';
    setProblem(null);
    setNotice(null);
    if (!file || trainingId === null) return;
    if (file.size > MAX_PDF_BYTES) {
      setProblem(PDF_TOO_LARGE);
      return;
    }
    upload.mutate(
      { path: { id: trainingId }, body: { file } },
      {
        onSuccess: () => setNotice('PDF enviado.'),
        onError: (error) => setProblem(pdfErrorMessage(error)),
      },
    );
  }

  return (
    <div className="flex flex-col items-start gap-3">
      {pdf ? (
        trainingId && (
          <div className="flex flex-col gap-1">
            <a
              href={trainingPdfUrl(trainingId)}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`Abrir ${pdf.name} (abre em uma nova aba)`}
              className="inline-flex min-h-11 max-w-full items-center gap-2 text-sm font-medium text-primary underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              <span className="break-all">{pdf.name}</span>
              <ExternalLink aria-hidden="true" className="size-4 shrink-0" />
            </a>
            <p className="text-sm text-muted-foreground">{formatFileSize(pdf.sizeBytes)}</p>
          </div>
        )
      ) : (
        <p className="text-sm text-muted-foreground">Este treino ainda não tem PDF.</p>
      )}
      {trainingId === null && canUpload && (
        <p className="text-sm text-muted-foreground">Salve o treino para enviar o PDF.</p>
      )}
      {trainingId !== null && canUpload && modeUnsaved && (
        <p className="text-sm font-medium">Salve o treino antes de enviar o PDF.</p>
      )}
      {trainingId !== null && canUpload && !modeUnsaved && (
        <>
          <p id={hintId} className="text-sm text-muted-foreground">
            {PDF_HINT}
          </p>
          <label
            htmlFor={inputId}
            className="inline-flex min-h-11 cursor-pointer items-center rounded-md border border-border bg-background px-4 text-sm font-medium hover:bg-muted focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-primary has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-50"
          >
            <input
              id={inputId}
              type="file"
              accept="application/pdf"
              className="sr-only"
              aria-describedby={hintId}
              disabled={upload.isPending}
              onChange={choose}
            />
            {upload.isPending ? 'Enviando…' : pdf ? 'Trocar PDF' : 'Enviar PDF'}
          </label>
        </>
      )}
      {problem && (
        <p role="alert" className="text-sm font-medium text-danger">
          {problem}
        </p>
      )}
      {notice && (
        <p role="status" className="text-sm font-medium">
          {notice}
        </p>
      )}
    </div>
  );
}
