import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import { daysToWarn, expiryMessage } from './password-expiry';
import { useCurrentActor } from './use-current-actor';

/** Opens "Minha conta" with the current password field focused. */
export const CHANGE_PASSWORD_HASH = '#alterar-senha';

/** Under the header of every panel screen while the password is about to expire. */
export function PasswordExpiryBanner() {
  const { user } = useCurrentActor();
  const days = daysToWarn(user?.passwordExpiresAt);
  if (days === null) return null;

  return (
    <div
      role="region"
      aria-label="Aviso de senha"
      className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 bg-accent px-4 py-2 text-sm text-accent-foreground"
    >
      <p className="font-semibold">{expiryMessage(days)}</p>
      <Button asChild variant="secondary" size="sm">
        <Link to={`/minha-conta${CHANGE_PASSWORD_HASH}`}>Alterar senha</Link>
      </Button>
    </div>
  );
}
