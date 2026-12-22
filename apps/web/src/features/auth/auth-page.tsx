import { useQueryClient } from '@tanstack/react-query';
import { useEffect, type ReactNode } from 'react';
import { Link, Outlet } from 'react-router';
import { Button } from '@/components/ui/button';

/**
 * Route of the pages anyone can open. Reaching one means nobody is signed in (logout, an ended
 * session), so cached data from the previous user is dropped here, once the protected screens are
 * gone and can't refetch it. Each page draws itself with `AuthLayout`.
 */
export function PublicLayout() {
  const queryClient = useQueryClient();
  useEffect(() => queryClient.clear(), [queryClient]);
  return <Outlet />;
}

export function BackToLogin() {
  return (
    <Button asChild variant="link">
      <Link to="/entrar">Voltar para entrar</Link>
    </Button>
  );
}

export function FormError({ id, children }: { id?: string; children: ReactNode }) {
  return (
    <p id={id} role="alert" className="text-sm font-medium text-danger">
      {children}
    </p>
  );
}
