import type { Metadata } from 'next';
import { LegalNoticesLazy } from '@/components/legal/LegalNoticesLazy';

export const metadata: Metadata = {
  title: 'Educational Notice, Privacy, Terms & Accessibility',
  description:
    'Educational purpose, non-affiliation disclosure, privacy overview, terms of educational use, and WCAG 2.2 AA accessibility statement for Criminal Law Practice Academy.',
  robots: { index: false, follow: false },
};

export default function LegalNoticesPage() {
  return <LegalNoticesLazy />;
}
