import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router';
import { Button } from '@/components/ui/button';
import { loginPathFor } from '@/lib/safe-redirect';
import { useCurrentActor } from './use-current-actor';

/**
 * Route wrapper for everything behind login. Without a session the visitor goes to `/entrar` and
 * comes back to the requested page afterwards.
 */
export function RequireAuth({ children }: { children: ReactNode }) {
  const { status, refetch } = useCurrentActor();
  const location = useLocation();

  if (status === 'loading') {
    return (
      <p role="status" className="p-4 text-sm text-muted-foreground">
        Carregando…
      </p>
    );
  }
  if (status === 'unauthenticated') return <Navigate to={loginPathFor(location)} replace />;
  if (status === 'error') {
    return (
      <div className="mx-auto flex max-w-sm flex-col items-start gap-4 p-4">
        <p role="alert" className="text-sm text-danger">
          Não foi possível verificar sua sessão. Confira sua conexão e tente novamente.
        </p>
        <Button type="button" onClick={() => void refetch()}>
          Tentar novamente
        </Button>
      </div>
    );
  }
  return children;
}
