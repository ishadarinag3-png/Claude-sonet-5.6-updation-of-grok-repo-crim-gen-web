import type { Metadata } from 'next';
import { JudgmentsPortalClient } from '@/components/JudgmentsPortalClient';
import { parseJudgmentFilterFromSearchParams } from '@/lib/judgments-search';

export const metadata: Metadata = {
  title: 'Daily Judgments Portal',
  description:
    'Search educational Indian criminal-law judgment digests (sample and draft records; none official-source-verified yet), neutral citations, statutory sections (BNS, BNSS, BSA, NDPS, NI Act), and multilingual headnotes. Always verify on the official Supreme Court / Punjab & Haryana High Court portal.',
};

const ALLOWED_JUDGMENT_PARAM_KEYS = [
  'q', 'title', 'citation', 'case', 'bench', 'section', 'headnote', 'court',
  'statute', 'tab', 'class', 'verification', 'from', 'to', 'pdf', 'sort',
] as const;

interface JudgmentsPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function JudgmentsPage({ searchParams }: JudgmentsPageProps) {
  const resolved = await searchParams;
  const params = new URLSearchParams();
  // Forward only the keys the filter parser understands, bounded to its
  // 500-char cap: unknown/prototype keys and unbounded values never reach it.
  for (const key of ALLOWED_JUDGMENT_PARAM_KEYS) {
    const raw = resolved[key];
    const value = typeof raw === 'string' ? raw : Array.isArray(raw) ? raw[0] : undefined;
    if (typeof value === 'string' && value.length <= 500) {
      params.set(key, value);
    }
  }
  const initialFilter = parseJudgmentFilterFromSearchParams(params);
  return <JudgmentsPortalClient initialFilter={initialFilter} />;
}
