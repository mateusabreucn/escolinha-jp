import { ArrowUpRight, Phone } from 'lucide-react';

const FALLBACK_PHONE_DISPLAY = '(64) 99273-7883';
const FALLBACK_PHONE_HREF = 'tel:+5564992737883';
const FALLBACK_INSTAGRAM_URL = 'https://www.instagram.com/escolinhajp/';

/**
 * M9-D20 static fallback page shown when the public API is unreachable and no cached response
 * exists yet. Keeps the foundation's shield, message, phone, and Instagram link accessible.
 */
export interface SiteFallbackProps {
  logoSrc?: string;
}

export function SiteFallback({ logoSrc = '/brand/shield.svg' }: SiteFallbackProps) {
  return (
    <main className="flex min-h-[100dvh] flex-col items-center justify-center bg-surface-inverse px-6 py-16 text-surface-inverse-foreground">
      <div className="w-full max-w-lg space-y-8 text-left">
        {/* Plain <img>: the shield is an SVG, unchanged from packages/design-tokens. */}
        <img src={logoSrc} alt="Escolinha JP" width={80} height={80} className="h-20 w-20" />

        <div className="space-y-3">
          <h1 className="font-display text-4xl font-extrabold tracking-tight text-surface-inverse-foreground sm:text-5xl">
            Estamos atualizando o site. Volte em instantes.
          </h1>
          <p className="text-base leading-relaxed text-surface-inverse-foreground/85">
            Enquanto o site retorna, você pode falar com a Escolinha JP pelo telefone ou acompanhar
            nossas novidades no Instagram.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <a
            href={FALLBACK_PHONE_HREF}
            className="inline-flex min-h-11 items-center gap-2 rounded-md bg-accent px-5 text-base font-semibold whitespace-nowrap text-accent-foreground transition-[transform,opacity] hover:opacity-90 active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none"
          >
            <Phone className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{FALLBACK_PHONE_DISPLAY}</span>
          </a>

          <a
            href={FALLBACK_INSTAGRAM_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-11 items-center gap-2 rounded-md border border-surface-inverse-foreground/40 px-5 text-base font-semibold whitespace-nowrap text-surface-inverse-foreground transition-colors hover:bg-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            <span>Instagram</span>
            <ArrowUpRight className="h-4 w-4 shrink-0" aria-hidden="true" />
          </a>
        </div>
      </div>
    </main>
  );
}
