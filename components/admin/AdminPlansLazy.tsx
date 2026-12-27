'use client';

import dynamic from 'next/dynamic';

// Code-split (perf10): /admin/plans was a client page statically
// importing the seed plan catalogue, putting the route at 192 kB
// First Load at 61a4194. The page body moved verbatim to
// AdminPlansClient (owner gate and payments-off copy unchanged) and
// loads via next/dynamic inside this tiny client wrapper (dynamic
// in a Server Component preloads and still counts — measured in
// perf7); SSR stays on.
const AdminPlansClient = dynamic(
  () => import('@/components/admin/AdminPlansClient').then((m) => m.AdminPlansClient),
  { loading: () => <div aria-hidden="true" className="min-h-[600px]" /> },
);

export function AdminPlansLazy() {
  return <AdminPlansClient />;
}
