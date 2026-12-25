import type { Metadata } from 'next';
import { DailyJudgmentsClient } from '@/components/daily-judgments/DailyJudgmentsClient';

export const metadata: Metadata = {
  title: 'Daily Judgments Entry Portal',
  description:
    'Official portal links for the Supreme Court of India, Punjab and Haryana High Court, and eCourts services with honest ingestion status indicators.',
  robots: { index: false, follow: false },
};

export default function DailyJudgmentsEntryPage() {
  return <DailyJudgmentsClient />;
}
