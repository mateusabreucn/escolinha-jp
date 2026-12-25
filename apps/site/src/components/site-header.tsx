'use client';

import { ArrowUpRight, Menu, X } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { isSafeExternalUrl } from '@/lib/format';

export interface SiteNavItem {
  href: string;
  label: string;
}

export interface SiteHeaderProps {
  brandName: string;
  navItems: readonly SiteNavItem[];
  instagramUrl: string | null;
  logoSrc?: string;
  homeHref?: string;
}

export function SiteHeader({
  brandName,
  navItems,
  instagramUrl,
  logoSrc = '/brand/shield.svg',
  homeHref = '#inicio',
}: SiteHeaderProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const safeInstagram = isSafeExternalUrl(instagramUrl) ? instagramUrl : null;

  return (
    <header className="sticky top-0 z-40 border-b border-border bg-background/95 backdrop-blur-sm">
      <a
        href="#conteudo"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-primary focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-primary-foreground focus:outline-2 focus:outline-offset-2 focus:outline-ring"
      >
        Pular para o conteúdo
      </a>

      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6 lg:h-[72px]">
        <Link
          href={homeHref}
          onClick={() => setMenuOpen(false)}
          className="flex min-h-11 shrink-0 items-center gap-3 rounded-md pr-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          {/* Plain <img>: the shield is an SVG, unchanged from packages/design-tokens. */}
          <img src={logoSrc} alt="" width={40} height={40} className="h-10 w-10 shrink-0" />
          <span className="font-display text-xl font-extrabold tracking-tight whitespace-nowrap text-primary sm:text-2xl">
            {brandName}
          </span>
        </Link>

        <nav aria-label="Navegação principal" className="hidden items-center gap-1 lg:flex">
          {navItems.map((item) => (
            <a
              key={item.href}
              href={item.href}
              className="inline-flex min-h-11 items-center rounded-md px-3 text-sm font-medium whitespace-nowrap text-foreground transition-colors hover:bg-muted hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              {item.label}
            </a>
          ))}
        </nav>

        <div className="flex items-center gap-2">
          {safeInstagram && (
            <a
              href={safeInstagram}
              target="_blank"
              rel="noopener noreferrer"
              className="hidden min-h-11 shrink-0 items-center gap-1.5 rounded-md border border-border bg-background px-4 text-sm font-semibold whitespace-nowrap text-foreground transition-[transform,color,border-color] hover:border-primary hover:text-primary active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring motion-reduce:transition-none lg:inline-flex"
            >
              <span>Instagram</span>
              <ArrowUpRight className="h-4 w-4 shrink-0" aria-hidden="true" />
            </a>
          )}

          <button
            type="button"
            aria-expanded={menuOpen}
            aria-controls="menu-movel"
            aria-label={menuOpen ? 'Fechar menu' : 'Abrir menu'}
            onClick={() => setMenuOpen((open) => !open)}
            className="inline-flex h-11 w-11 items-center justify-center rounded-md border border-border text-foreground transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring lg:hidden"
          >
            {menuOpen ? (
              <X className="h-5 w-5" aria-hidden="true" />
            ) : (
              <Menu className="h-5 w-5" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>

      {menuOpen && (
        <nav
          id="menu-movel"
          aria-label="Navegação principal"
          className="border-t border-border bg-background px-4 pt-2 pb-4 sm:px-6 lg:hidden"
        >
          <ul className="flex flex-col gap-1">
            {navItems.map((item) => (
              <li key={item.href}>
                <a
                  href={item.href}
                  onClick={() => setMenuOpen(false)}
                  className="flex min-h-11 items-center rounded-md px-3 text-base font-medium text-foreground transition-colors hover:bg-muted hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                >
                  {item.label}
                </a>
              </li>
            ))}
          </ul>
          {safeInstagram && (
            <div className="mt-3 border-t border-border pt-3">
              <a
                href={safeInstagram}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => setMenuOpen(false)}
                className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-md border border-border px-4 text-base font-semibold text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              >
                <span>Instagram</span>
                <ArrowUpRight className="h-4 w-4 shrink-0" aria-hidden="true" />
              </a>
            </div>
          )}
        </nav>
      )}
    </header>
  );
}
