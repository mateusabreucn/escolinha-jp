import { Link, Outlet, type RouteObject } from 'react-router';
import { AccountPage } from '@/features/account/account-page';
import { AuditPage } from '@/features/audit/audit-page';
import { AthleteProfilePage } from '@/features/athletes/athlete-profile-page';
import { AthletesPage } from '@/features/athletes/athletes-page';
import { AppShell } from '@/components/app-shell/app-shell';
import { PublicLayout } from '@/features/auth/auth-page';
import { ExpiredPasswordPage } from '@/features/auth/expired-password-page';
import { ForgotPasswordPage } from '@/features/auth/forgot-password-page';
import { InvitePage } from '@/features/auth/invite-page';
import { LoginPage } from '@/features/auth/login-page';
import { RequireAuth } from '@/features/auth/require-auth';
import { ResetPasswordPage } from '@/features/auth/reset-password-page';
import { FrequencyPage } from '@/features/attendance/frequency-page';
import { EventRollCallPage, RollCallPage } from '@/features/attendance/roll-call-page';
import { ReviewQueuePage } from '@/features/documents/review-queue-page';
import { EnrollmentDetailPage } from '@/features/enrollments/enrollment-detail-page';
import { EnrollmentsPage } from '@/features/enrollments/enrollments-page';
import { EnrollmentFormPage } from '@/features/enrollment-form/enrollment-form-page';
import { EditEventPage, NewEventPage } from '@/features/events/event-form-page';
import { EventPage } from '@/features/events/event-page';
import { EventsPage } from '@/features/events/events-page';
import { MuralPage } from '@/features/feed/mural-page';
import { EditPostPage, NewPostPage } from '@/features/feed/post-composer-page';
import { PostPage } from '@/features/feed/post-page';
import { GroupDetailPage } from '@/features/groups/group-detail-page';
import { GroupsPage } from '@/features/groups/groups-page';
import { InventoryItemPage } from '@/features/inventory/inventory-item-page';
import { InventoryPage } from '@/features/inventory/inventory-page';
import { AttendanceSettingsPage } from '@/features/settings/attendance-settings-page';
import { CompetitionSettingsPage } from '@/features/settings/competition-settings-page';
import { CatalogPage } from '@/features/settings/catalog-page';
import { FoundationSettingsPage } from '@/features/settings/foundation-settings-page';
import { MyAreaPage, MyAreaRedirect } from '@/features/my-area/my-area-page';
import { SettingsPage } from '@/features/settings/settings-page';
import { SitePage } from '@/features/site/site-page';
import { AssignmentPage } from '@/features/trainings/assignment-page';
import { NewTrainingPage } from '@/features/trainings/new-training-page';
import { TrainingPage } from '@/features/trainings/training-page';
import { TrainingsPage } from '@/features/trainings/trainings-page';
import { WeekPage } from '@/features/trainings/week-page';
import { UsersPage } from '@/features/users/users-page';
import { HomePage } from '@/pages/home-page';

function Layout() {
  return (
    <AppShell>
      <Outlet />
    </AppShell>
  );
}

function NotFoundPage() {
  return (
    <div className="mx-auto flex max-w-2xl flex-col items-start gap-4">
      <h1 className="text-2xl font-semibold">Página não encontrada</h1>
      <p className="text-sm text-muted-foreground">O endereço que você abriu não existe.</p>
      <Link
        to="/"
        className="flex min-h-11 items-center text-sm font-medium text-primary underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      >
        Voltar ao início
      </Link>
    </div>
  );
}

export const routes: RouteObject[] = [
  // Public and outside both layouts: no login, no app shell, and nothing clears the query cache.
  { path: '/inscricao', element: <EnrollmentFormPage /> },
  {
    element: <PublicLayout />,
    children: [
      { path: '/entrar', element: <LoginPage /> },
      { path: '/esqueci-a-senha', element: <ForgotPasswordPage /> },
      { path: '/convite', element: <InvitePage /> },
      { path: '/redefinir-senha', element: <ResetPasswordPage /> },
    ],
  },
  {
    // Signed in but outside the app shell: with an expired password this is the only screen.
    path: '/senha-expirada',
    element: (
      <RequireAuth expiredScreen>
        <ExpiredPasswordPage />
      </RequireAuth>
    ),
  },
  {
    // The roll calls work offline once opened (M6-D6, M7-D34): the only routes that may fall back
    // to the user remembered on this phone when the session cannot be checked for lack of network.
    element: (
      <RequireAuth allowOffline>
        <Layout />
      </RequireAuth>
    ),
    children: [
      { path: '/chamada/:assignmentId', element: <RollCallPage /> },
      { path: '/chamada/evento/:eventId/:date', element: <EventRollCallPage /> },
    ],
  },
  {
    element: (
      <RequireAuth>
        <Layout />
      </RequireAuth>
    ),
    children: [
      { path: '/', element: <HomePage /> },
      { path: '/inscricoes', element: <EnrollmentsPage /> },
      { path: '/inscricoes/:id', element: <EnrollmentDetailPage /> },
      { path: '/atletas', element: <AthletesPage /> },
      { path: '/atletas/:id', element: <AthleteProfilePage /> },
      { path: '/grupos', element: <GroupsPage /> },
      { path: '/grupos/:id', element: <GroupDetailPage /> },
      { path: '/treinos', element: <TrainingsPage /> },
      { path: '/treinos/novo', element: <NewTrainingPage /> },
      { path: '/treinos/:id', element: <TrainingPage /> },
      { path: '/semana', element: <WeekPage /> },
      { path: '/atribuicoes/:id', element: <AssignmentPage /> },
      { path: '/eventos', element: <EventsPage /> },
      { path: '/eventos/novo', element: <NewEventPage /> },
      { path: '/eventos/:id', element: <EventPage /> },
      { path: '/eventos/:id/editar', element: <EditEventPage /> },
      { path: '/mural', element: <MuralPage /> },
      { path: '/mural/novo', element: <NewPostPage /> },
      { path: '/mural/:id', element: <PostPage /> },
      { path: '/mural/:id/editar', element: <EditPostPage /> },
      { path: '/estoque', element: <InventoryPage /> },
      { path: '/estoque/itens/:id', element: <InventoryItemPage /> },
      { path: '/site', element: <SitePage /> },
      { path: '/documentos', element: <ReviewQueuePage /> },
      { path: '/frequencia', element: <FrequencyPage /> },
      { path: '/minha-area', element: <MyAreaRedirect /> },
      { path: '/minha-area/:athleteId', element: <MyAreaPage /> },
      { path: '/usuarios', element: <UsersPage /> },
      { path: '/minha-conta', element: <AccountPage /> },
      { path: '/auditoria', element: <AuditPage /> },
      { path: '/configuracoes', element: <SettingsPage /> },
      { path: '/configuracoes/fundacao', element: <FoundationSettingsPage /> },
      { path: '/configuracoes/frequencia', element: <AttendanceSettingsPage /> },
      { path: '/configuracoes/competicoes', element: <CompetitionSettingsPage /> },
      { path: '/configuracoes/:catalog', element: <CatalogPage /> },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
];
