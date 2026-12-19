import { getApiDocumentsReviewQueueOptions } from '@escolinha/api-client';
import { can } from '@escolinha/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { TabError, TabLoading } from '@/features/athletes/tab-states';
import { NO_ACCESS } from '@/features/athletes/labels';
import { useCurrentActor } from '@/features/auth/use-current-actor';
import { cn } from '@/lib/utils';
import { ReviewItem } from './review-item';

const PAGE_SIZE = 25;

function Queue() {
  const [page, setPage] = useState(1);
  const [notice, setNotice] = useState<string | null>(null);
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
      {notice && (
        <p role="alert" className="rounded-md border border-accent bg-accent/30 p-3 text-sm">
          {notice}
        </p>
      )}
      {list.data.documents.length === 0 ? (
        <p className="text-muted-foreground">Nenhum documento aguardando análise.</p>
      ) : (
        <ul
          aria-label="Documentos para análise"
          className={cn('flex flex-col gap-3', list.isPlaceholderData && 'opacity-60')}
        >
          {list.data.documents.map((document) => (
            <ReviewItem key={document.id} document={document} onConflict={setNotice} />
          ))}
        </ul>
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
    </div>
  );
}

/** `/documentos`: the review queue, for whoever holds `documents.review` (management, admin). */
export function ReviewQueuePage() {
  const { actor, status } = useCurrentActor();
  const allowed = actor !== null && can(actor, 'documents.review');

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-4">
      <h1 className="text-2xl font-semibold">Documentos</h1>
      {status === 'loading' ? <TabLoading /> : allowed ? <Queue /> : <p>{NO_ACCESS}</p>}
    </div>
  );
}
