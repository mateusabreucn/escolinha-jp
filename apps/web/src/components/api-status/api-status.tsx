import { getApiHealthOptions } from '@escolinha/api-client';
import { useQuery } from '@tanstack/react-query';
import { cn } from '@/lib/utils';

export function ApiStatus() {
  const { data, isError, isPending } = useQuery({
    ...getApiHealthOptions(),
    refetchInterval: 30_000,
    retry: false,
  });
  if (isPending) return <p className="text-sm text-muted-foreground">API: verificando…</p>;

  const ok = !isError && data.status === 'ok';
  return (
    <p role="status" className={cn('text-sm font-medium', ok ? 'text-success' : 'text-danger')}>
      {ok ? 'API: OK' : 'API: indisponível'}
    </p>
  );
}
