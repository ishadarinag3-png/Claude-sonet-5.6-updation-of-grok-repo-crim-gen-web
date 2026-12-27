'use client';

import dynamic from 'next/dynamic';

// Code-split (perf13): /admin was a whole-page client body
// statically importing Firestore, AcademyProvider, course-metadata
// and roadmap-data, putting the route at 414 kB First Load (406
// gzip kB page-entry) at c8b1e0b — the heaviest route overall.
// The page body moved verbatim to AdminClient (owner gate, tab
// panels and their ssr:false splits unchanged) and loads via
// next/dynamic inside this tiny client wrapper (dynamic in a
// Server Component preloads and still counts — measured in perf7);
// SSR stays on for the shell and content, copy, languages and
// design are verbatim.
const AdminClient = dynamic(
  () => import('@/components/admin/AdminClient').then((m) => m.AdminClient),
  { loading: () => <div className="min-h-[600px]" /> },
);

export function AdminLazy() {
  return <AdminClient />;
}
