import { Outlet, type RouteObject } from 'react-router';
import { AppShell } from '@/components/app-shell/app-shell';
import { HomePage } from '@/pages/home-page';
import { LoginPage } from '@/pages/login-page';

function Layout() {
  return (
    <AppShell>
      <Outlet />
    </AppShell>
  );
}

export const routes: RouteObject[] = [
  {
    element: <Layout />,
    children: [
      { path: '/', element: <HomePage /> },
      { path: '/entrar', element: <LoginPage /> },
    ],
  },
];
