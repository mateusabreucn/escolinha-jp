import type { ReactNode } from 'react';
import { Outlet } from 'react-router';
import { Card } from '@/components/ui/card';

/** Layout of the pages anyone can open: no navigation, content centred for a phone. */
export function PublicLayout() {
  return (
    <main className="mx-auto min-h-dvh w-full max-w-sm p-4">
      <Outlet />
    </main>
  );
}

/** Shield, one `h1` and a card: the frame shared by the login, invite and reset pages. */
export function AuthPage({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-4 py-4">
      <img src="/brand/shield.svg" alt="Escolinha JP" width={96} height={96} className="mx-auto" />
      <h1 className="text-center text-2xl font-semibold">{title}</h1>
      <Card>{children}</Card>
    </div>
  );
}

export function FormError({ id, children }: { id?: string; children: ReactNode }) {
  return (
    <p id={id} role="alert" className="text-sm font-medium text-danger">
      {children}
    </p>
  );
}
