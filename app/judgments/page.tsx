import type { Metadata } from 'next';
import { JudgmentsPortalClient } from '@/components/JudgmentsPortalClient';
import { parseJudgmentFilterFromSearchParams } from '@/lib/judgments-search';

export const metadata: Metadata = {
  title: 'Daily Judgments Portal',
  description:
    'Search educational Indian criminal-law judgment digests (sample and draft records; none official-source-verified yet), neutral citations, statutory sections (BNS, BNSS, BSA, NDPS, NI Act), and multilingual headnotes. Always verify on the official Supreme Court / Punjab & Haryana High Court portal.',
};

interface JudgmentsPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function JudgmentsPage({ searchParams }: JudgmentsPageProps) {
  const resolved = await searchParams;
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(resolved)) {
    if (typeof value === 'string') {
      params.set(key, value);
    } else if (Array.isArray(value) && typeof value[0] === 'string') {
      params.set(key, value[0]);
    }
  }
  const initialFilter = parseJudgmentFilterFromSearchParams(params);
  return <JudgmentsPortalClient initialFilter={initialFilter} />;
}
