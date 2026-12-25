import { ArrowUpRight } from 'lucide-react';
import Link from 'next/link';
import { isSafeExternalUrl } from '@/lib/format';

export interface SiteFooterProps {
  /** The foundation's name; its contact details are in "Onde estamos" only. */
  name: string | null;
  instagramUrl: string | null;
  logoSrc?: string;
}

const linkClass =
  'inline-flex min-h-11 items-center gap-1.5 font-semibold underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent';

export function SiteFooter({ name, instagramUrl, logoSrc = '/brand/shield.svg' }: SiteFooterProps) {
  const safeInstagram = isSafeExternalUrl(instagramUrl) ? instagramUrl : null;

  return (
    <footer className="bg-surface-inverse text-surface-inverse-foreground">
      <div className="mx-auto flex max-w-6xl flex-col gap-x-8 gap-y-4 px-4 py-7 sm:px-6 md:flex-row md:items-center md:justify-between">
        <div className="flex items-center gap-3.5">
          {/* Plain <img>: the shield is an SVG and works cleanly on surface-inverse. */}
          <img src={logoSrc} alt="" width={44} height={44} className="h-11 w-11 shrink-0" />
          <p className="font-display text-xl leading-tight font-bold">{name ?? 'Escolinha JP'}</p>
        </div>
        <ul className="flex flex-wrap gap-x-6">
          {safeInstagram && (
            <li>
              <a
                href={safeInstagram}
                target="_blank"
                rel="noopener noreferrer"
                className={linkClass}
              >
                <span>Instagram</span>
                <ArrowUpRight className="h-4 w-4 shrink-0" aria-hidden="true" />
              </a>
            </li>
          )}
          <li>
            <Link href="/privacidade" className={linkClass}>
              Privacidade
            </Link>
          </li>
          <li>
            <Link href="/termos" className={linkClass}>
              Termos
            </Link>
          </li>
        </ul>
      </div>
    </footer>
  );
}
