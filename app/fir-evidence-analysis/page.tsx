import type { Metadata } from 'next';
import { FirEvidenceAnalysisLazy } from '@/components/analysis/FirEvidenceAnalysisLazy';

export const metadata: Metadata = {
  title: 'FIR, Charge-Sheet & Evidence Contradiction Analysis | Criminal Law Practice Academy',
  description:
    'Fictional Punjab criminal-practice FIR, Challan, witness statement, and BSA s. 63 / IEA s. 65B evidence contradiction training workbench.',
  robots: { index: false, follow: false },
};

export default function FirEvidenceAnalysisPage() {
  return <FirEvidenceAnalysisLazy />;
}
