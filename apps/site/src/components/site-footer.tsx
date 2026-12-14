import type { PublicSite } from '@escolinha/api-client';
import { ArrowUpRight } from 'lucide-react';
import Link from 'next/link';
import { formatPhoneHref, isSafeExternalUrl } from '@/lib/format';

export interface SiteFooterProps {
  foundation: PublicSite['foundation'];
  instagramUrl: string | null;
  logoSrc?: string;
}

export function SiteFooter({
  foundation,
  instagramUrl,
  logoSrc = '/brand/shield.svg',
}: SiteFooterProps) {
  const name = foundation.name ?? 'Escolinha JP';
  const phoneHref = foundation.phone ? formatPhoneHref(foundation.phone) : null;
  const safeInstagram = isSafeExternalUrl(instagramUrl) ? instagramUrl : null;

  return (
    <footer className="bg-surface-inverse text-surface-inverse-foreground">
      <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6 lg:py-16">
        <div className="grid grid-cols-1 gap-10 md:grid-cols-12">
          <div className="space-y-4 md:col-span-6">
            <div className="flex items-center gap-3.5">
              {/* Plain <img>: the shield is an SVG and works cleanly on surface-inverse. */}
              <img src={logoSrc} alt="" width={48} height={48} className="h-12 w-12 shrink-0" />
              <p className="font-display text-2xl font-extrabold tracking-tight text-surface-inverse-foreground">
                {name}
              </p>
            </div>
            {foundation.address && (
              <p className="max-w-[52ch] text-base leading-relaxed text-surface-inverse-foreground/85">
                {foundation.address}
              </p>
            )}
          </div>

          <div className="space-y-2 md:col-span-3">
            <h2 className="font-display text-lg font-bold tracking-tight text-surface-inverse-foreground">
              Contato
            </h2>
            <ul className="space-y-1.5 text-base">
              {foundation.phone && (
                <li>
                  {phoneHref ? (
                    <a
                      href={phoneHref}
                      className="inline-flex min-h-11 items-center text-surface-inverse-foreground/90 underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                    >
                      {foundation.phone}
                    </a>
                  ) : (
                    <span className="text-surface-inverse-foreground/90">{foundation.phone}</span>
                  )}
                </li>
              )}
              {foundation.email && (
                <li>
                  <a
                    href={`mailto:${foundation.email}`}
                    className="inline-flex min-h-11 items-center [overflow-wrap:anywhere] text-surface-inverse-foreground/90 underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                  >
                    {foundation.email}
                  </a>
                </li>
              )}
              {safeInstagram && (
                <li>
                  <a
                    href={safeInstagram}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-11 items-center gap-1.5 text-surface-inverse-foreground/90 underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                  >
                    <span>Instagram</span>
                    <ArrowUpRight className="h-4 w-4 shrink-0" aria-hidden="true" />
                  </a>
                </li>
              )}
            </ul>
          </div>

          <div className="space-y-2 md:col-span-3">
            <h2 className="font-display text-lg font-bold tracking-tight text-surface-inverse-foreground">
              Institucional
            </h2>
            <ul className="space-y-1.5 text-base">
              <li>
                <Link
                  href="/privacidade"
                  className="inline-flex min-h-11 items-center text-surface-inverse-foreground/90 underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                >
                  Privacidade
                </Link>
              </li>
              <li>
                <Link
                  href="/termos"
                  className="inline-flex min-h-11 items-center text-surface-inverse-foreground/90 underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                >
                  Termos
                </Link>
              </li>
            </ul>
          </div>
        </div>
      </div>
    </footer>
  );
}
