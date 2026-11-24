import { client } from '@escolinha/api-client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter, RouterProvider } from 'react-router';
import './index.css';
import { installUnauthorizedHandler } from './features/auth/unauthorized-handler';
import { routes } from './router';

// The panel and the API share an origin (same host, /api/* proxied), so relative URLs are used.
client.setConfig({ baseUrl: '' });

const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 30_000, refetchOnWindowFocus: false } },
});
const router = createBrowserRouter(routes);
// Any 401 from the API (an ended session) sends the user to /entrar.
installUnauthorizedHandler({ queryClient, router });

const root = document.getElementById('root');
if (!root) throw new Error('Root element not found');
createRoot(root).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </StrictMode>,
);
