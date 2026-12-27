import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { JudgmentDetailLazy } from '@/components/JudgmentDetailLazy';
import { findArchiveJudgmentBySlug } from '@/lib/judgments-archive';
import { isPublishedJudgmentSlug } from '@/lib/published-judgment.server';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const found = findArchiveJudgmentBySlug(slug);
  if (found) {
    return {
      title: `${found.caseTitle} — ${found.courtName}`,
      description: `${found.citation} | Statutes: ${found.statutes.join(', ')}. ${found.headnote.slice(0, 150)}`,
    };
  }
  return {
    title: `Criminal Judgment Digest — ${slug.replace(/-/g, ' ')}`,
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
  // Repo3 fix (08b9f52): unknown slugs are a real 404, not a soft-404 page.
  if (!findArchiveJudgmentBySlug(slug) && !(await isPublishedJudgmentSlug(slug))) notFound();
  // Resolve the bundled archive record server-side (perf5) so the client
  // bundle does not statically import the archive/precedent corpus.
  return <JudgmentDetailLazy slug={slug} initialJudgment={findArchiveJudgmentBySlug(slug)} />;
}
