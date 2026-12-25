import type { Metadata } from 'next';
import dynamic from 'next/dynamic';
import { JudgmentSearchClient } from '@/components/research/JudgmentSearchClient';

// Below-the-fold prototype panel: code-split so its JS is not in the
// judgment-search First Load bundle (SSR stays on, content unchanged).
const GroupedSearchPrototype = dynamic(
  () => import('@/components/research/GroupedSearchPrototype').then((m) => m.GroupedSearchPrototype),
  { loading: () => <div aria-hidden="true" className="min-h-[240px]" /> },
);

export const metadata: Metadata = {
  title: 'Advanced Judgment & Citation Search · Criminal Law Practice Academy',
  description:
    'Search judgments and citations by court, bench, year and statute, with links to related statutory provisions. Records are for research and education only; check every judgment against the official court record before relying on it — none is presented as verified or as settled good law.',
  robots: { index: false, follow: false },
};

export default function JudgmentSearchPage() {
  return (<><JudgmentSearchClient /><GroupedSearchPrototype /></>);
}
