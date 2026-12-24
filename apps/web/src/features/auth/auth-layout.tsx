import type { ReactNode } from 'react';

interface AuthLayoutProps {
  /** The screen's only `h1`, above the form. */
  title: string;
  /** What goes under the title, in a column 400 px wide at most. */
  children: ReactNode;
}

/**
 * The frame of the screens shown outside the app shell: a deep blue brand band beside the content
 * from `md` up, on top of it on a phone. It holds no session or cache logic, so a signed-in screen
 * may use it too (the forced password change).
 */
export function AuthLayout({ title, children }: AuthLayoutProps) {
  return (
    <div className="flex min-h-dvh flex-col md:flex-row">
      <header className="flex flex-col items-center justify-center gap-6 bg-surface-inverse p-5 text-center text-surface-inverse-foreground md:w-[45%] md:p-8">
        {/* The emblem only on white, at 192 px; under 120 px, the shield (brand guidelines). */}
        <picture className="md:rounded-lg md:bg-logo-surface md:p-8">
          <source media="(min-width: 48rem)" srcSet="/brand/emblem.svg" width={192} height={204} />
          <img src="/brand/shield.svg" alt="Escolinha JP" width={80} height={80} />
        </picture>
        <div className="hidden max-w-sm flex-col gap-2 md:flex">
          <p className="font-display text-2xl font-bold">
            Escolinha de Atletismo e Fundação Social JP
          </p>
          {/* The public site's own description (apps/site/src/app/page.tsx). */}
          <p className="text-base">
            Formação esportiva e Circuito de Corridas de Rua em Rio Verde, GO.
          </p>
        </div>
      </header>
      <main className="flex flex-1 justify-center px-4 py-8 md:items-center">
        <div className="flex w-full max-w-100 flex-col gap-6">
          <h1 className="text-2xl font-semibold">{title}</h1>
          {children}
        </div>
      </main>
    </div>
  );
}
