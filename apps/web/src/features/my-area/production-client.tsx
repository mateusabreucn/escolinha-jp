import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { Toaster } from '@/components/ui/sonner';
import { routes } from '@/router';

/** The query defaults of `main.tsx`; see `renderRoutesAsInProduction`. */
/**
 * `renderRoutes` with the query defaults of `main.tsx`: data stays fresh for 30 s and nothing
 * refetches when the app regains focus unless its own hook asks for it. The plain helper keeps
 * the library's defaults, where every stale query refetches on focus, so it cannot tell whether
 * a hook asked. Pass `staleTime: 0` to make a focus refetch due at once.
 */
export function productionQueryClient(staleTime = 30_000) {
  return new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime, refetchOnWindowFocus: false } },
  });
}

export function renderRoutesAsInProduction(path: string, { staleTime = 30_000 } = {}) {
  const queryClient = productionQueryClient(staleTime);
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
      <Toaster />
    </QueryClientProvider>,
  );
  return { router, queryClient };
}

/** The installed app coming back to the front (the phone's screen on again). */
export function regainFocus() {
  act(() => void window.dispatchEvent(new Event('visibilitychange')));
}
