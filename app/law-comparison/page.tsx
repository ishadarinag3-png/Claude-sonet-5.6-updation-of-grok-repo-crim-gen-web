import type { Metadata } from 'next';
import { LawComparisonLazy } from '@/components/practice-lab/LawComparisonLazy';

export const metadata: Metadata = {
  title: 'IPC/BNS, CrPC/BNSS & IEA/BSA Comparison Workbench',
  description:
    'Three statutory comparison workbenches with independent substantive, procedural, and evidence transitional applicability analysis for India and Punjab.',
  robots: { index: false, follow: false },
};

export default function LawComparisonPage() {
  return <LawComparisonLazy />;
}
