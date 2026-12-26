import type {NextConfig} from 'next';

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // No framework fingerprint header; no browser source maps in production.
  poweredByHeader: false,
  productionBrowserSourceMaps: false,
  eslint: {
    ignoreDuringBuilds: true,
  },
  typescript: {
    ignoreBuildErrors: false,
  },
  // No remote image hosts: docs/design/MEDIA-REGISTRY.md forbids stock/
  // placeholder hosts (picsum etc.); artwork is local Roman assets only.
  experimental: {
    // 79 files import lucide-react; keep icon imports tree-shaken per route.
    optimizePackageImports: ['lucide-react'],
  },
  images: {
    // Modern formats first: Roman artwork JPEGs are ~800-970 kB sources;
    // AVIF/WebP derivatives cut mobile image bytes materially.
    formats: ['image/avif', 'image/webp'],
    remotePatterns: [],
    dangerouslyAllowSVG: false,
  },
  // Application baseline. Enforced CSP is the narrow subset that cannot
  // break Next/Firebase (framing/base/object/form/manifest); the full
  // script/style/connect policy stays report-only until violation data
  // from the production host proves it safe to enforce.
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=(), browsing-topics=(), usb=(), bluetooth=(), accelerometer=(), gyroscope=(), magnetometer=(), midi=(), autoplay=(), encrypted-media=(), picture-in-picture=(), screen-wake-lock=(), fullscreen=(self)' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'X-DNS-Prefetch-Control', value: 'off' },
          { key: 'Cross-Origin-Opener-Policy', value: 'same-origin-allow-popups' },
          { key: 'Cross-Origin-Resource-Policy', value: 'same-origin' },
          { key: 'X-Permitted-Cross-Domain-Policies', value: 'none' },
          // Enforced: no route frames this app, no plugins/objects, forms
          // and manifests stay same-origin. upgrade-insecure-requests only
          // on the explicit HTTPS production host (with HSTS below).
          {
            key: 'Content-Security-Policy',
            value:
              "frame-ancestors 'none'; base-uri 'self'; object-src 'none'; form-action 'self'; manifest-src 'self'" +
              (process.env.CLPA_HTTPS_PRODUCTION === 'true' ? '; upgrade-insecure-requests' : ''),
          },
          // Report-only full policy: gather violations against Firebase
          // Auth/Firestore, Google Fonts and placeholder images before
          // enforcing script/style/connect restrictions.
          {
            key: 'Content-Security-Policy-Report-Only',
            value:
              "default-src 'self'; script-src 'self' 'unsafe-inline' https://apis.google.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; img-src 'self' data: blob: https://*.googleusercontent.com; font-src 'self' data: https://fonts.gstatic.com; connect-src 'self' https://*.googleapis.com https://*.firebaseio.com wss://*.firebaseio.com https://securetoken.googleapis.com https://identitytoolkit.googleapis.com; frame-src https://*.firebaseapp.com https://accounts.google.com; worker-src 'self' blob:; frame-ancestors 'none'; base-uri 'self'; object-src 'none'; form-action 'self'",
          },
          // HSTS only on the real HTTPS production host (explicit opt-in),
          // starting with a short max-age ramp; never preload without owner decision.
          ...(process.env.CLPA_HTTPS_PRODUCTION === 'true'
            ? [{ key: 'Strict-Transport-Security', value: 'max-age=86400' }]
            : []),
        ],
      },
      {
        // The shell worker script must always revalidate so cache-policy
        // updates reach installed clients immediately.
        source: '/sw.js',
        headers: [
          { key: 'Cache-Control', value: 'no-cache, no-store, must-revalidate' },
          { key: 'Service-Worker-Allowed', value: '/' },
          { key: 'Content-Type', value: 'application/javascript; charset=utf-8' },
        ],
      },
      {
        source: '/admin/:path*',
        // Authenticated surface: never shared-cacheable, incl. error pages.
        headers: [
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Cache-Control', value: 'no-store' },
        ],
      },
      {
        source: '/api/:path*',
        // Defence in depth: routes set no-store themselves; config covers
        // any route/error response that omits it (cache-poisoning guard).
        headers: [
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Cache-Control', value: 'no-store' },
        ],
      },
    ];
  },
  output: 'standalone',
  transpilePackages: ['motion'],
  webpack: (config, {dev}) => {
    // HMR is disabled in AI Studio via DISABLE_HMR env var.
    // Do not modify—file watching is disabled to prevent flickering during agent edits.
    if (dev && process.env.DISABLE_HMR === 'true') {
      config.watchOptions = {
        ignored: /.*/,
      };
    }
    return config;
  },
};

export default nextConfig;
