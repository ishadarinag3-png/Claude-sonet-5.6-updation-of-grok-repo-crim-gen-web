import type { Metadata } from 'next';
import { JudgmentSearchLazy } from '@/components/research/JudgmentSearchLazy';

export const metadata: Metadata = {
  title: 'Advanced Judgment & Citation Search · Criminal Law Practice Academy',
  description:
    'Search judgments and citations by court, bench, year and statute, with links to related statutory provisions. Records are for research and education only; check every judgment against the official court record before relying on it — none is presented as verified or as settled good law.',
  robots: { index: false, follow: false },
};

export default function JudgmentSearchPage() {
  return <JudgmentSearchLazy />;
}
