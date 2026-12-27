import type { Metadata } from 'next';
import { CourtWorkflowsLazy } from '@/components/workflows/CourtWorkflowsLazy';

export const metadata: Metadata = {
  title: 'Citation Alerts & Court Workflows (Phase 44 & 62) | Criminal Law Practice Academy',
  description:
    'Case citation & statutory alerts and Sangrur, Sunam & Punjab & Haryana High Court criminal procedure workflow checklists. Strictly educational, non-filing-ready outlines.',
  robots: {
    index: false,
    follow: false,
  },
};

export default function CourtWorkflowsPage() {
  return <CourtWorkflowsLazy />;
}
