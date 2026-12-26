import type { Viewport } from 'next';
import { buildRootMetadata } from '@/lib/seo';
import {
  Cinzel,
  Source_Serif_4,
  Plus_Jakarta_Sans,
  IBM_Plex_Mono,
  Noto_Sans_Gurmukhi,
  Noto_Sans_Devanagari,
} from 'next/font/google';
import './globals.css';
import { AcademyProvider } from '@/components/AcademyProvider';
import { AppShell } from '@/components/AppShell';
import { PwaRegistrar } from '@/components/PwaRegistrar';

const cinzel = Cinzel({
  subsets: ['latin'],
  variable: '--font-display',
  display: 'swap',
});

const sourceSerif = Source_Serif_4({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  style: ['normal', 'italic'],
  variable: '--font-serif',
  display: 'swap',
});

const jakarta = Plus_Jakarta_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-sans',
  display: 'swap',
});

const ibmMono = IBM_Plex_Mono({
  subsets: ['latin'],
  weight: ['400', '500', '600'],
  variable: '--font-mono',
  display: 'swap',
  preload: false,
});

const notoGurmukhi = Noto_Sans_Gurmukhi({
  subsets: ['gurmukhi'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-gurmukhi',
  display: 'swap',
});

const notoDevanagari = Noto_Sans_Devanagari({
  subsets: ['devanagari'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-devanagari',
  display: 'swap',
  preload: false,
});

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#F8F4EA' },
    { media: '(prefers-color-scheme: dark)', color: '#17263D' },
  ],
};

export const metadata = {
  ...buildRootMetadata(process.env),
  appleWebApp: { capable: true, title: 'CLPA', statusBarStyle: 'default' as const },
};

const THEME_INIT_SCRIPT = `(function(){try{var t=localStorage.getItem('clpa_theme');var r=document.documentElement;if(t==='imperial'){r.classList.add('dark');}else if(t==='reading'){r.classList.add('reading-mode');}var w=localStorage.getItem('clpa_reading_width');if(w==='narrow'||w==='standard'||w==='wide'){r.dataset.readingWidth=w;}var s=localStorage.getItem('clpa_reading_size');if(s==='normal'||s==='large'||s==='xlarge'){r.dataset.readingSize=s;}var q=new URLSearchParams(location.search).get('lang');var l=(q==='pa'||q==='hi'||q==='en'||q==='bilingual')?q:localStorage.getItem('clpa_lang');r.lang=(l==='pa'||l==='hi')?l:'en';}catch(e){}})();`;

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html
      lang="en"
      className={`${cinzel.variable} ${sourceSerif.variable} ${jakarta.variable} ${ibmMono.variable} ${notoGurmukhi.variable} ${notoDevanagari.variable}`}
      suppressHydrationWarning
    >
      <body suppressHydrationWarning className="min-h-screen">
        <script
          suppressHydrationWarning
          dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }}
        />
        <PwaRegistrar />
        <AcademyProvider>
          <AppShell>{children}</AppShell>
        </AcademyProvider>
      </body>
    </html>
  );
}
