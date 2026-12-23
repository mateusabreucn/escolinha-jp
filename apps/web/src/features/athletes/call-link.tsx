import { Phone } from 'lucide-react';
import { maskPhone } from '@/lib/masks';

/**
 * A phone to call with one tap. Stored phones are Brazilian, digits only with the area code, so the
 * link adds the country.
 */
export function CallLink({ digits, name }: { digits: string; name: string }) {
  return (
    <a
      href={`tel:+55${digits}`}
      aria-label={`Ligar para ${name}, ${maskPhone(digits)}`}
      className="flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-md border border-primary px-4 text-sm font-medium text-primary hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
    >
      <Phone aria-hidden className="size-4" />
      {maskPhone(digits)}
    </a>
  );
}
