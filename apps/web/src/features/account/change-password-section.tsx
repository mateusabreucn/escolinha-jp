import { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router';
import { Button } from '@/components/ui/button';
import { Card, CardTitle } from '@/components/ui/card';
import { ChangePasswordForm } from '@/features/auth/change-password-form';
import { daysToWarn, expiryMessage, formatExpiryDate } from '@/features/auth/password-expiry';
import { CHANGE_PASSWORD_HASH } from '@/features/auth/password-expiry-banner';

/** "Alterar senha" in "Minha conta": until when the password is valid, and the change form. */
export function ChangePasswordSection({ expiresAt }: { expiresAt: string | null | undefined }) {
  const currentRef = useRef<HTMLInputElement>(null);
  const [changed, setChanged] = useState(false);
  const { hash, key } = useLocation();
  // The banner under the header leads here; `key` also covers a second press on this page.
  useEffect(() => {
    if (hash === CHANGE_PASSWORD_HASH) currentRef.current?.focus();
  }, [hash, key]);
  const days = daysToWarn(expiresAt);

  return (
    <section aria-labelledby="change-password-title">
      <Card className="flex flex-col gap-3">
        <CardTitle id="change-password-title">Alterar senha</CardTitle>
        {expiresAt && (
          <p className="text-sm text-muted-foreground">
            Sua senha vale até {formatExpiryDate(expiresAt)}.
          </p>
        )}
        {days !== null && (
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-md bg-accent px-3 py-2 text-sm text-accent-foreground">
            <p className="font-semibold">{expiryMessage(days)}</p>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => currentRef.current?.focus()}
            >
              Alterar senha
            </Button>
          </div>
        )}
        <div className="flex flex-col md:max-w-100">
          <ChangePasswordForm
            currentRef={currentRef}
            onChanged={() => setChanged(true)}
            submitVariant="secondary"
          />
        </div>
        {/* Under the button, where the eyes are after sending on a phone. */}
        {changed && (
          <p role="status" className="text-sm font-medium text-success">
            Os outros dispositivos foram desconectados.
          </p>
        )}
      </Card>
    </section>
  );
}
