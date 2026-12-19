import { Copy } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useCurrentActor } from '@/features/auth/use-current-actor';

/** The staff roles that hand the public enrollment link to families (M4-D1). */
const SHARING_ROLES = ['admin', 'management', 'coach'];

/**
 * "Copiar link de inscrição": copies `/inscricao` of this site. When the browser refuses the
 * clipboard, the link is shown in a field so it can be copied by hand. The link is public, so this
 * only decides who is offered the button; the API has nothing to protect here.
 */
export function CopyEnrollmentLink() {
  const { user } = useCurrentActor();
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle');
  if (user === null || !user.roles.some((role) => SHARING_ROLES.includes(role))) return null;

  const link = `${window.location.origin}/inscricao`;

  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      setState('copied');
    } catch {
      setState('failed');
    }
  }

  return (
    <div className="flex flex-col items-start gap-2">
      <Button type="button" variant="secondary" onClick={() => void copy()}>
        <Copy aria-hidden="true" className="size-4" />
        Copiar link de inscrição
      </Button>
      <p role="status" className="text-sm font-medium">
        {state === 'copied' ? 'Link copiado.' : ''}
      </p>
      {state === 'failed' && (
        <div className="flex w-full flex-col gap-1">
          <p className="text-sm text-muted-foreground">
            Não foi possível copiar sozinho. Copie o link abaixo.
          </p>
          <Label htmlFor="enrollment-link">Link de inscrição</Label>
          <Input
            id="enrollment-link"
            readOnly
            value={link}
            onFocus={(event) => event.currentTarget.select()}
          />
        </div>
      )}
    </div>
  );
}
