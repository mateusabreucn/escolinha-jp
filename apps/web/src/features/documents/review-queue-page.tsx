import { getApiDocumentsReviewQueueOptions, type ReviewQueueItem } from '@escolinha/api-client';
import { can } from '@escolinha/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { FileCheck } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { ListEmptyState } from '@/components/ui/empty-state';
import { PageHeader } from '@/components/ui/page-header';
import { TabError, TabLoading } from '@/features/athletes/tab-states';
import { NO_ACCESS } from '@/features/athletes/labels';
import { useCurrentActor } from '@/features/auth/use-current-actor';
import { ResubmissionDialog } from './resubmission-dialog';
import { ReviewList } from './review-list';

const PAGE_SIZE = 25;

function Queue() {
  const [page, setPage] = useState(1);
  const [asking, setAsking] = useState<ReviewQueueItem | null>(null);
  const list = useQuery({
    ...getApiDocumentsReviewQueueOptions({ query: { page, pageSize: PAGE_SIZE } }),
    placeholderData: keepPreviousData,
    retry: false,
  });
  const pages = Math.max(1, Math.ceil((list.data?.total ?? 0) / PAGE_SIZE));

  // Reviewing the last item of the last page leaves that page empty: step back to the new last one.
  useEffect(() => {
    if (list.data !== undefined && !list.isPlaceholderData && page > pages) setPage(pages);
  }, [list.data, list.isPlaceholderData, page, pages]);

  if (list.isPending) return <TabLoading />;
  if (list.isError) {
    return (
      <TabError
        error={list.error}
        message="Não foi possível carregar os documentos."
        onRetry={() => void list.refetch()}
      />
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {list.data.documents.length === 0 ? (
        <ListEmptyState
          icon={FileCheck}
          title="Nenhum documento aguardando análise."
          description="Quando uma família enviar um documento, ele aparece aqui."
          hasActiveFilters={false}
          onClearFilters={() => undefined}
        />
      ) : (
        <ReviewList
          documents={list.data.documents}
          stale={list.isPlaceholderData}
          onAskResubmission={setAsking}
        />
      )}
      {pages > 1 && (
        <nav aria-label="Páginas" className="flex items-center justify-between gap-3">
          <Button
            type="button"
            variant="secondary"
            disabled={page <= 1}
            onClick={() => setPage(page - 1)}
          >
            Anterior
          </Button>
          <p className="text-sm text-muted-foreground">
            Página {page} de {pages}
          </p>
          <Button
            type="button"
            variant="secondary"
            disabled={page >= pages}
            onClick={() => setPage(page + 1)}
          >
            Próxima
          </Button>
        </nav>
      )}
      {asking && (
        <ResubmissionDialog
          documentId={asking.id}
          athleteName={asking.athlete.fullName}
          onClose={() => setAsking(null)}
        />
      )}
    </div>
  );
}

/** `/documentos`: the review queue, for whoever holds `documents.review` (management, admin). */
export function ReviewQueuePage() {
  const { actor, status } = useCurrentActor();
  const allowed = actor !== null && can(actor, 'documents.review');

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-4">
      <PageHeader title="Documentos" />
      {status === 'loading' ? <TabLoading /> : allowed ? <Queue /> : <p>{NO_ACCESS}</p>}
    </div>
  );
}
