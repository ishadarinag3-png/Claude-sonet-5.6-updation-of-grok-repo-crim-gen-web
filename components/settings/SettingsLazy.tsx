'use client';

import dynamic from 'next/dynamic';

// Code-split (perf10): /settings was a client page statically
// importing the toolbar selectors and ui-strings, putting the route
// at 198 kB First Load at 61a4194. The page body moved verbatim to
// SettingsClient and loads via next/dynamic inside this tiny client
// wrapper (dynamic in a Server Component preloads and still counts —
// measured in perf7); SSR stays on and content, copy, languages and
// design are verbatim.
const SettingsClient = dynamic(
  () => import('@/components/settings/SettingsClient').then((m) => m.SettingsClient),
  { loading: () => <div aria-hidden="true" className="min-h-[600px]" /> },
);

export function SettingsLazy() {
  return <SettingsClient />;
}
