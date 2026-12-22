import { useSignOut } from '@/components/app-shell/use-sign-out';
import { Button } from '@/components/ui/button';
import { AuthLayout } from './auth-layout';
import { ChangePasswordForm } from './change-password-form';
import { useCurrentActor } from './use-current-actor';

/** `/senha-expirada`: with an expired password, changing it (or leaving) is all there is to do. */
export function ExpiredPasswordPage() {
  const { user } = useCurrentActor();
  const { signOut, signingOut, confirmation } = useSignOut(user?.id ?? null);

  return (
    <AuthLayout title="Senha expirada">
      <p className="text-base">Sua senha expirou. Crie uma nova senha para continuar.</p>
      {/* Once changed, the route guard sees a current password and goes home. */}
      <ChangePasswordForm />
      <Button type="button" variant="secondary" onClick={signOut} disabled={signingOut}>
        Sair
      </Button>
      {confirmation}
    </AuthLayout>
  );
}
