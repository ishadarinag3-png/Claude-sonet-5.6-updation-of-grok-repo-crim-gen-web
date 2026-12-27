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

// Split normal/italic (perf14): one combined call preloaded both faces
// (~49 + ~50 kB woff2 on every route). Italic serif is never the LCP
// text, so it loads on demand via its @font-face (display: swap, same
// family/weights/variable); only the normal face stays preloaded.
const sourceSerif = Source_Serif_4({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-serif',
  display: 'swap',
});

const sourceSerifItalic = Source_Serif_4({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  style: ['italic'],
  variable: '--font-serif',
  display: 'swap',
  preload: false,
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

// No preload (perf14, mirroring Devanagari/mono below): the default
// language is English, so forcing the ~32 kB Gurmukhi face ahead of
// LCP content on every route wasted first-paint bandwidth. The face
// still loads on demand (unicode-range + display: swap) wherever
// Punjabi text renders; family/weights/variable unchanged.
const notoGurmukhi = Noto_Sans_Gurmukhi({
  subsets: ['gurmukhi'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-gurmukhi',
  display: 'swap',
  preload: false,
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
      className={`${cinzel.variable} ${sourceSerif.variable} ${sourceSerifItalic.variable} ${jakarta.variable} ${ibmMono.variable} ${notoGurmukhi.variable} ${notoDevanagari.variable}`}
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
