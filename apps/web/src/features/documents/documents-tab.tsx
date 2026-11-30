import { getApiAthletesByIdDocumentsOptions } from '@escolinha/api-client';
import { useQuery } from '@tanstack/react-query';
import { useId } from 'react';
import { TabError, TabLoading } from '@/features/athletes/tab-states';
import { FolderRow } from './folder-row';
import { UPLOAD_HINT } from './labels';

/**
 * The athlete's digital folder: one row per document type that applies, with its status and an
 * upload. Shown in the staff's "Atletas" profile and in the family's "Minha área"; the API checks
 * `documents.read` and `documents.upload` on every request.
 */
export function DocumentsTab({ athleteId, canUpload }: { athleteId: string; canUpload: boolean }) {
  const hintId = useId();
  const folder = useQuery({
    ...getApiAthletesByIdDocumentsOptions({ path: { id: athleteId } }),
    retry: false,
  });

  if (folder.isPending) return <TabLoading />;
  if (folder.isError) {
    return (
      <TabError
        error={folder.error}
        message="Não foi possível carregar os documentos."
        onRetry={() => void folder.refetch()}
      />
    );
  }
  if (folder.data.types.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">Nenhum documento é necessário no momento.</p>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      {canUpload && (
        <p id={hintId} className="text-sm text-muted-foreground">
          {UPLOAD_HINT} No celular, você pode tirar a foto na hora.
        </p>
      )}
      <ul aria-label="Documentos do atleta" className="flex flex-col gap-3">
        {folder.data.types.map((entry) => (
          <FolderRow
            key={entry.documentType.id}
            athleteId={athleteId}
            entry={entry}
            hintId={hintId}
            canUpload={canUpload}
          />
        ))}
      </ul>
    </div>
  );
}
