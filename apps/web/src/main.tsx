import { client } from '@escolinha/api-client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter, RouterProvider } from 'react-router';
import '@fontsource/barlow/latin-400.css';
import '@fontsource/barlow/latin-500.css';
import '@fontsource/barlow/latin-600.css';
import '@fontsource/barlow-condensed/latin-700.css';
import '@fontsource/barlow-condensed/latin-800.css';
import '@fontsource/barlow-condensed/latin-900.css';
import '@fontsource/barlow-condensed/latin-900-italic.css';
import './index.css';
import { Toaster } from './components/ui/sonner';
import { TooltipProvider } from './components/ui/tooltip';
import { installUnauthorizedHandler } from './features/auth/unauthorized-handler';
import { startPreferences } from './features/preferences/preferences';
import { loadRuntimeConfig } from './features/site/site-url';
import { routes } from './router';

// The panel and the API share an origin (same host, /api/* proxied), so relative URLs are used.
client.setConfig({ baseUrl: '' });

const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 30_000, refetchOnWindowFocus: false } },
});
const router = createBrowserRouter(routes);
// Any 401 from the API (an ended session) sends the user to /entrar.
installUnauthorizedHandler({ router });

// Already on the page since theme.js; from here on they follow the menu, the other tabs and the device.
startPreferences();

const root = document.getElementById('root');
if (!root) throw new Error('Root element not found');
// The site URL differs per environment and is served at runtime (/config.json), so it is read
// before the first render. A failed read never blocks the panel: it keeps the local fallback.
await loadRuntimeConfig();
createRoot(root).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <RouterProvider router={router} />
      </TooltipProvider>
      <Toaster />
    </QueryClientProvider>
  </StrictMode>,
);
