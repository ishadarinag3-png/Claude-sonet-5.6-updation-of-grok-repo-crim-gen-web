'use client';

import { useEffect } from 'react';

/**
 * Registers the PWA shell service worker (public/sw.js) in production
 * only. The worker caches just the standalone offline notice, manifest
 * and icons; it never caches legal content, API responses or user data.
 * Registration failure is non-fatal — the academy works without it.
 */
export function PwaRegistrar() {
  useEffect(() => {
    if (process.env.NODE_ENV !== 'production') return;
    if (!('serviceWorker' in navigator)) return;
    if (!window.isSecureContext) return;

    let cancelled = false;
    const register = () => {
      if (cancelled) return;
      navigator.serviceWorker.register('/sw.js', { scope: '/', updateViaCache: 'none' })
        .catch(() => {
          // Offline shell is an enhancement; never surface as an error.
        });
    };

    if (document.readyState === 'complete') {
      register();
    } else {
      window.addEventListener('load', register, { once: true });
    }
    return () => {
      cancelled = true;
      window.removeEventListener('load', register);
    };
  }, []);

  return null;
}
