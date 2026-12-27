'use client';

import dynamic from 'next/dynamic';

// Code-split (perf7): VerificationAuditClient statically imports the full
// verification-audit-queue library and the corpora behind it, which put
// this noindex owner/demo route at 340-364 kB First Load. Loading it
// via next/dynamic inside this tiny client wrapper keeps that JS out
// of First Load so the shared shell paints first (dynamic in a Server
// Component preloads and still counts — measured in perf7); SSR stays
// on and content, copy, languages and design are verbatim.
const VerificationAuditClient = dynamic(
  () => import('@/components/audit/VerificationAuditClient').then((m) => m.VerificationAuditClient),
  { loading: () => <div aria-hidden="true" className="min-h-[600px]" /> },
);

export function VerificationAuditLazy() {
  return <VerificationAuditClient />;
}
