import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';
import { SiteShell } from '@/components/site-shell';

export default function NotFound() {
  return (
    <SiteShell site={null}>
      <section className="mx-auto flex max-w-3xl flex-col items-start gap-6 px-4 py-16 sm:px-6 lg:py-24">
        <div className="h-1.5 w-14 rounded-full bg-accent" aria-hidden="true" />
        <p className="text-sm font-semibold text-muted-foreground">Erro 404</p>
        <h1 className="font-display text-4xl font-extrabold leading-tight tracking-tight text-primary sm:text-5xl">
          Página não encontrada
        </h1>
        <p className="max-w-[54ch] text-base leading-relaxed text-muted-foreground">
          O endereço que você procurou não existe ou esta publicação não está mais disponível.
        </p>
        <div className="flex flex-wrap items-center gap-3 pt-2">
          <Link
            href="/"
            className="inline-flex min-h-11 items-center gap-2 rounded-md bg-primary px-5 text-base font-semibold text-primary-foreground transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            <ArrowLeft className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Voltar ao início</span>
          </Link>
          <Link
            href="/novidades"
            className="inline-flex min-h-11 items-center rounded-md border border-border bg-background px-5 text-base font-semibold text-foreground transition-colors hover:border-primary hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            Ver novidades
          </Link>
        </div>
      </section>
    </SiteShell>
  );
}
