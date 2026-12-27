import { cache } from 'react';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { JudgmentDetailLazy } from '@/components/JudgmentDetailLazy';
import { findArchiveJudgmentBySlug } from '@/lib/judgments-archive';
import { isPublishedJudgmentSlug } from '@/lib/published-judgment.server';

// One Firestore lookup per request, shared by generateMetadata and the
// page. isPublishedJudgmentSlug fails closed (false) on any backend
// failure, so unknown/unverifiable slugs are a real 404, never an
// error boundary (audit P1, 2026-12-27).
const isPublished = cache(isPublishedJudgmentSlug);

async function assertJudgmentExists(slug: string): Promise<void> {
  if (!findArchiveJudgmentBySlug(slug) && !(await isPublished(slug))) notFound();
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  // Fail closed before any metadata is emitted for an unknown slug.
  // The real HTTP 404 status depends on there being no loading.tsx
  // Suspense boundary above this segment streaming a 200 shell first
  // (the former root loading.tsx did exactly that — audit P1,
  // 2026-12-27; it now lives on the practice-lab leaf segment).
  await assertJudgmentExists(slug);
  const found = findArchiveJudgmentBySlug(slug);
  if (found) {
    return {
      title: `${found.caseTitle} — ${found.courtName}`,
      description: `${found.citation} | Statutes: ${found.statutes.join(', ')}. ${found.headnote.slice(0, 150)}`,
    };
  }
  return {
    title: 'Criminal Judgment Digest',
    description:
      'Indian criminal judgment digest (educational; verification status shown on the record) with statutory sections and multilingual headnotes on Criminal Law Practice Academy.',
  };
}

export default async function JudgmentSlugPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  await assertJudgmentExists(slug);
  // Resolve the bundled archive record server-side (perf5) so the client
  // bundle does not statically import the archive/precedent corpus.
  return <JudgmentDetailLazy slug={slug} initialJudgment={findArchiveJudgmentBySlug(slug)} />;
}
