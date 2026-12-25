import type { Metadata } from 'next';
import { Barlow, Barlow_Condensed } from 'next/font/google';
import type { ReactNode } from 'react';
import { getSiteUrl } from '@/lib/seo';
import './globals.css';

// next/font downloads the files at build time and serves them from our own origin. Its generated
// fallbacks are off: globals.css has measured ones for the weights we use.
const barlow = Barlow({
  subsets: ['latin'],
  weight: ['400', '500', '600'],
  display: 'swap',
  adjustFontFallback: false,
  variable: '--font-barlow',
});
const barlowCondensed = Barlow_Condensed({
  subsets: ['latin'],
  weight: ['700', '800', '900'],
  style: ['normal', 'italic'],
  display: 'swap',
  adjustFontFallback: false,
  variable: '--font-barlow-condensed',
});

const DEFAULT_DESCRIPTION =
  'Escolinha de Atletismo e Fundação Social JP: formação esportiva e Circuito de Corridas de Rua em Rio Verde, GO.';

export const metadata: Metadata = {
  metadataBase: new URL(getSiteUrl()),
  title: {
    default: 'Escolinha JP',
    template: '%s | Escolinha JP',
  },
  description: DEFAULT_DESCRIPTION,
  openGraph: {
    type: 'website',
    locale: 'pt_BR',
    siteName: 'Escolinha JP',
    title: 'Escolinha JP',
    description: DEFAULT_DESCRIPTION,
  },
  twitter: {
    card: 'summary',
    title: 'Escolinha JP',
    description: DEFAULT_DESCRIPTION,
  },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="pt-BR" className={`${barlow.variable} ${barlowCondensed.variable}`}>
      <body>{children}</body>
    </html>
  );
}
