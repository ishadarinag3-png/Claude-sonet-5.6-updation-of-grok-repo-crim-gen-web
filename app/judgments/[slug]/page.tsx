import type { Metadata } from 'next';
import { JudgmentDetailClient } from '@/components/JudgmentDetailClient';
import { findArchiveJudgmentBySlug } from '@/lib/judgments-archive';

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
  // Resolve the bundled archive record server-side (perf5) so the client
  // bundle does not statically import the archive/precedent corpus.
  return <JudgmentDetailClient slug={slug} initialJudgment={findArchiveJudgmentBySlug(slug)} />;
}
