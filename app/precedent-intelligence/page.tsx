import React, { Suspense } from 'react';
import type { Metadata } from 'next';
import { PrecedentIntelligenceClient } from '@/components/research/PrecedentIntelligenceClient';

export const metadata: Metadata = {
  title: 'Evidence-Backed Precedent Intelligence · Criminal Law Practice Academy',
  description:
    'See how judgments cite, and are cited by, other judgments, with the exact paragraph or excerpt relied on. A judgment is never treated as settled law just because no later criticism was found; check the official court record before relying on it.',
  robots: { index: false, follow: false },
};

export default function PrecedentIntelligencePage() {
  return (
    <Suspense fallback={<div className="max-w-6xl mx-auto px-4 py-10 text-sm">Loading Precedent Intelligence…</div>}>
      <PrecedentIntelligenceClient />
    </Suspense>
  );
}
