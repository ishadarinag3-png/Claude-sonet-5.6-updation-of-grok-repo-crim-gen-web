import type { MetadataRoute } from 'next';

/**
 * Installable PWA shell only. The service worker caches a standalone
 * offline notice, the manifest and icons — never application routes,
 * judgments, lessons, API responses or user data. Legal content requires
 * a network connection and is not cached for offline reliance, so nothing
 * shown offline can be mistaken for current law.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Criminal Law Practice Academy',
    short_name: 'CLPA',
    description:
      'Criminal Law Practice Academy — installable shell. Legal content requires a network connection and is not cached for offline reliance.',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    orientation: 'portrait-primary',
    background_color: '#F8F4EA',
    theme_color: '#782C3C',
    lang: 'en',
    categories: ['education'],
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
