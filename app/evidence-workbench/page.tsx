import type { Metadata } from 'next';
import { EvidenceWorkbenchLazy } from '@/components/practice-lab/EvidenceWorkbenchLazy';

export const metadata: Metadata = {
  title: 'Criminal Evidence Workbench (BSA 2023 & IEA 1872)',
  description:
    'Dedicated criminal evidence workbench covering witness examination, documentary exhibits, objections, and three-question electronic evidence analysis.',
  robots: { index: false, follow: false },
};

export default function EvidenceWorkbenchPage() {
  return <EvidenceWorkbenchLazy />;
}
