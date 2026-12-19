import type { EnrollmentOptions } from '@escolinha/api-client';
import { X } from 'lucide-react';
import { useId, useRef, useState, type ChangeEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import {
  ACCEPT_ATTRIBUTE,
  MAX_ENROLLMENT_FILES,
  attachmentsProblem,
  fileProblem,
  formatFileSize,
  type AttachedFile,
} from './documents';

type DocumentType = EnrollmentOptions['documentTypes'][number];

interface DocumentsSectionProps {
  documentTypes: readonly DocumentType[];
  attached: readonly AttachedFile[];
  onChange: (attached: AttachedFile[]) => void;
}

/**
 * The enrollment document types, all optional, each with its own file picker (M4-D3). Files stay
 * in memory until they are sent; nothing is stored in the browser.
 */
export function DocumentsSection({ documentTypes, attached, onChange }: DocumentsSectionProps) {
  const [problems, setProblems] = useState<string[]>([]);
  const nextId = useRef(0);
  const listId = useId();

  function pick(documentTypeId: string, event: ChangeEvent<HTMLInputElement>) {
    const picked = Array.from(event.target.files ?? []);
    // Clearing lets the family pick the same file again after removing it.
    event.target.value = '';
    const found: string[] = [];
    let next = [...attached];
    for (const file of picked) {
      const problem = fileProblem(file);
      if (problem) {
        found.push(problem);
        continue;
      }
      nextId.current += 1;
      const candidate = [...next, { id: `file-${nextId.current}`, documentTypeId, file }];
      const overall = attachmentsProblem(candidate);
      if (overall) {
        if (!found.includes(overall)) found.push(overall);
        continue;
      }
      next = candidate;
    }
    setProblems(found);
    onChange(next);
  }

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted-foreground">
        Envie os documentos que já tiver. Nenhum é obrigatório e você pode entregar o resto depois.
        Envie no máximo {MAX_ENROLLMENT_FILES} arquivos, com até 30 MB no total.
      </p>
      {documentTypes.length === 0 && (
        <p className="text-sm text-muted-foreground">
          Não há documentos para enviar agora. Você pode continuar.
        </p>
      )}
      {documentTypes.map((type) => {
        const id = `${listId}-${type.id}`;
        const mine = attached.filter((item) => item.documentTypeId === type.id);
        return (
          <div key={type.id} className="flex flex-col gap-2 rounded-lg border border-border p-3">
            <Label htmlFor={id}>{type.name}</Label>
            <input
              id={id}
              type="file"
              multiple
              aria-describedby={`${id}-hint`}
              accept={ACCEPT_ATTRIBUTE}
              className="min-h-11 w-full text-sm file:mr-3 file:min-h-11 file:rounded-md file:border file:border-border file:bg-muted file:px-3 file:text-sm file:font-medium"
              onChange={(event) => pick(type.id, event)}
            />
            <p id={`${id}-hint`} className="text-sm text-muted-foreground">
              PDF, JPEG, PNG ou WEBP, até 10 MB
            </p>
            {mine.length > 0 && (
              <ul className="flex flex-col gap-2">
                {mine.map((item) => (
                  <li key={item.id} className="flex items-center justify-between gap-2 text-sm">
                    <span className="min-w-0 break-words">
                      <span>{item.file.name}</span>{' '}
                      <span className="text-muted-foreground">
                        ({formatFileSize(item.file.size)})
                      </span>
                    </span>
                    <Button
                      type="button"
                      variant="secondary"
                      aria-label={`Remover arquivo ${item.file.name}`}
                      onClick={() => onChange(attached.filter((other) => other.id !== item.id))}
                    >
                      <X aria-hidden className="size-4" />
                      Remover
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        );
      })}
      {problems.length > 0 && (
        <ul role="alert" className="flex flex-col gap-1 text-sm font-medium text-danger">
          {problems.map((problem) => (
            <li key={problem}>{problem}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
