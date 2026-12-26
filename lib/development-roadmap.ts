/**
 * Native roadmap supplement. Phases 1–40 and original X/XA registers remain
 * in final-phase-plan.json (also consumed by the isolated 40-phase demo).
 * Later-phase names and classifications reconcile PHASE-AUDIT.md with the
 * routes actually present in this snapshot; none imply legal/live acceptance.
 */

/** Deep-freeze shared constants so roadmap status cannot be rewritten at runtime. */
function deepFreeze<T>(value: T): T {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const v of Object.values(value as Record<string, unknown>)) deepFreeze(v);
    Object.freeze(value);
  }
  return value;
}

export const ROADMAP_PHASE_COUNT = 65;
type Status = 'Implemented but unverified' | 'Partially implemented' | 'Not implemented' | 'Infrastructure only' | 'Blocked';
type WorkbenchLink = { href: string; label: string };
export const FOUNDATION_LINKS: Partial<Record<number, WorkbenchLink>> = deepFreeze({
  1: { href: '/', label: 'Academy home' },
  2: { href: '/design-system', label: 'Roman design system' },
  3: { href: '/courses', label: 'Course directory' },
  4: { href: '/admin', label: 'Owner-only administration' },
  5: { href: '/notebook', label: 'Learner notebook' },
  6: { href: '/practice-lab', label: 'Punjab practice lab' },
  7: { href: '/precedents', label: 'Precedents and sources' },
  8: { href: '/daily-judgments', label: 'Official courts and judgments' },
  10: { href: '/courses#academic-phase-ac29-companion', label: 'AC29 draft academic companion (separate from operational acceptance)' },
  11: { href: '/courses#phase11-complaint-to-police-report', label: 'Complaint journey' },
  12: { href: '/courses#phase12-custody-bail-offices', label: 'Custody, bail and court offices' },
  13: { href: '/courses#phase13-medical-forensic-records', label: 'Medical and forensic records' },
  14: { href: '/courses#phase14-exhibits-electronic-evidence', label: 'Exhibits and electronic records' },
  15: { href: '/courses#phase15-trial-advocacy', label: 'Trial advocacy' },
  16: { href: '/courses#phase16-vigilance-ndps-arms', label: 'Special-statute practice' },
  17: { href: '/courses#phase17-matrimonial-protective-remedies', label: 'Matrimonial and protective remedies' },
  18: { href: '/courses#phase18-motor-accidents-mact', label: 'Motor accidents and MACT' },
  19: { href: '/courses#phase19-punjab-special-cyber-financial', label: 'Punjab, cyber and financial files' },
});
export const EARLY_PHASE_STATUS: Readonly<Record<number, Status>> = deepFreeze({
  1: 'Implemented but unverified', 2: 'Implemented but unverified', 3: 'Partially implemented',
  4: 'Partially implemented', 5: 'Partially implemented', 6: 'Implemented but unverified',
  7: 'Implemented but unverified', 8: 'Implemented but unverified', 9: 'Partially implemented',
  10: 'Not implemented', 11: 'Partially implemented', 12: 'Partially implemented',
  13: 'Partially implemented', 14: 'Partially implemented', 15: 'Partially implemented',
  16: 'Partially implemented', 17: 'Partially implemented', 18: 'Partially implemented',
  19: 'Partially implemented',
});
export const ENGINEERING_PHASE_STATUS: Readonly<Record<number, Status>> = deepFreeze({
  30: 'Partially implemented', 31: 'Infrastructure only', 32: 'Partially implemented',
  33: 'Infrastructure only', 34: 'Infrastructure only', 35: 'Blocked',
  36: 'Infrastructure only', 37: 'Partially implemented', 38: 'Infrastructure only',
  39: 'Infrastructure only', 40: 'Blocked',
});
interface ExtensionPhase {
  number: number;
  title: string;
  pa: string;
  description: string;
  href: string;
  status: 'Partially implemented' | 'Blocked';
  acceptance: string;
}

export const EXTENDED_PHASES: readonly ExtensionPhase[] = deepFreeze([
  { number: 41, title: 'Bidirectional statutory comparison', pa: 'ਕਾਨੂੰਨੀ ਧਾਰਾਵਾਂ ਦੀ ਦੋ-ਪਾਸੀ ਤੁਲਨਾ', description: 'Compare BNS/IPC, BNSS/CrPC and BSA/IEA; distinguish correspondence from transitional applicability.', href: '/law-comparison', status: 'Partially implemented', acceptance: 'Independent statutory mapping and applicability review pending.' },
  { number: 42, title: 'Advanced judgment and citation search', pa: 'ਫ਼ੈਸਲਿਆਂ ਅਤੇ ਹਵਾਲਿਆਂ ਦੀ ਖੋਜ', description: 'Search sample and synthetic records by court, statute and evidence-gated treatment.', href: '/judgment-search', status: 'Partially implemented', acceptance: 'Official-source corpus and four-part verification pending.' },
  { number: 43, title: 'Evidence-backed precedent intelligence', pa: 'ਨਜ਼ੀਰ ਅਤੇ ਸਬੂਤ-ਅਧਾਰਿਤ ਹਵਾਲੇ', description: 'Inspect cited relationships without inferring a precedent is good law.', href: '/precedent-intelligence', status: 'Partially implemented', acceptance: 'Verified evidence, pinpoints and owner review pending.' },
  { number: 44, title: 'Case citation and statutory watch alerts', pa: 'ਕੇਸ ਹਵਾਲੇ ਅਤੇ ਕਾਨੂੰਨੀ ਬਦਲਾਅ ਦੀ ਨਿਗਰਾਨੀ', description: 'Practise non-sensitive watchlists against draft demonstration records.', href: '/court-workflows', status: 'Partially implemented', acceptance: 'Legal review and live alert validation pending.' },
  { number: 45, title: 'Research folders and chamber brief export', pa: 'ਖੋਜ ਫੋਲਡਰ ਅਤੇ ਚੈਂਬਰ ਬ੍ਰੀਫ਼', description: 'Organise fictional research and review non-filing-ready briefs.', href: '/chamber-workspace', status: 'Partially implemented', acceptance: 'Verified records, privacy review and owner approval pending.' },
  { number: 46, title: 'Punjab legal updates and judgment intelligence', pa: 'ਪੰਜਾਬ ਦੇ ਕਾਨੂੰਨੀ ਅਪਡੇਟ ਅਤੇ ਫ਼ੈਸਲੇ', description: 'Explore synthetic editorial examples and official-source workflows.', href: '/legal-updates', status: 'Partially implemented', acceptance: 'Live official-source curation and review pending.' },
  { number: 47, title: 'Personalised legal digests and order summaries', pa: 'ਨਿੱਜੀ ਕਾਨੂੰਨੀ ਸਾਰ ਅਤੇ ਹੁਕਮਾਂ ਦਾ ਸਾਰ', description: 'Configure draft digests and structured practice summaries.', href: '/legal-digests', status: 'Partially implemented', acceptance: 'Verified digest material and owner approval pending.' },
  { number: 48, title: 'Punjabi-English legal assistance and statutory links', pa: 'ਪੰਜਾਬੀ-ਅੰਗਰੇਜ਼ੀ ਕਾਨੂੰਨੀ ਸਹਾਇਤਾ', description: 'Study draft courtroom vocabulary and related statutory links.', href: '/legal-digests', status: 'Partially implemented', acceptance: 'Independent language and legal review pending.' },
  { number: 49, title: 'Owner editorial workflow and Punjab practice bulletin', pa: 'ਮਾਲਕ ਦੀ ਸੰਪਾਦਕੀ ਸਮੀਖਿਆ ਅਤੇ ਪੰਜਾਬ ਬੁਲੇਟਿਨ', description: 'Follow draft, legal-review and verified stages using synthetic bulletin issues.', href: '/legal-updates#practice-bulletin', status: 'Partially implemented', acceptance: 'Live editorial review and source verification pending.' },
  { number: 50, title: 'Criminal law topic hubs and source attribution', pa: 'ਫ਼ੌਜਦਾਰੀ ਕਾਨੂੰਨ ਦੇ ਵਿਸ਼ੇ ਅਤੇ ਸਰੋਤ', description: 'Explore connected course and practice materials by topic.', href: '/practice-hub', status: 'Partially implemented', acceptance: 'Legal review of hubs and source attributions pending.' },
  { number: 51, title: 'Unified cross-academy search and knowledge links', pa: 'ਅਕੈਡਮੀ ਦੀ ਸਾਂਝੀ ਖੋਜ ਅਤੇ ਗਿਆਨ ਲਿੰਕ', description: 'Search indexed academy learning, research and update records.', href: '/practice-hub', status: 'Partially implemented', acceptance: 'Complete indexing, verified links and source review pending.' },
  { number: 52, title: 'Punjabi/Hindi bilingual and audio accessibility', pa: 'ਪੰਜਾਬੀ/ਹਿੰਦੀ ਭਾਸ਼ਾ ਅਤੇ ਆਡੀਓ ਪਹੁੰਚ', description: 'Inspect bilingual and read-aloud accessibility; guided study analytics also use the practice tutor.', href: '/legal-digests#bilingual-audio-parity', status: 'Partially implemented', acceptance: 'Full translation, audio, real-device and accessibility acceptance pending.' },
  { number: 53, title: 'Legal-verification audit dashboard', pa: 'ਕਾਨੂੰਨੀ ਤਸਦੀਕ ਜਾਂਚ ਡੈਸ਼ਬੋਰਡ', description: 'Inspect compliance checks across draft academy records.', href: '/verification-audit', status: 'Partially implemented', acceptance: 'Independent verification and owner acceptance pending.' },
  { number: 54, title: 'Owner editorial review and four-part verification gate', pa: 'ਮਾਲਕ ਦੀ ਸਮੀਖਿਆ ਅਤੇ ਚਾਰ-ਹਿੱਸਿਆਂ ਦੀ ਤਸਦੀਕ', description: 'Review outstanding draft records and the approval requirements.', href: '/verification-audit', status: 'Partially implemented', acceptance: 'Owner-only live review and legal sign-off pending.' },
  { number: 55, title: 'Controlled launch, observability and disaster recovery', pa: 'ਨਿਯੰਤਰਿਤ ਸ਼ੁਰੂਆਤ ਅਤੇ ਆਫ਼ਤ ਤੋਂ ਰਿਕਵਰੀ', description: 'Inspect the release-readiness rehearsal; launch is not authorised.', href: '/release-readiness', status: 'Blocked', acceptance: 'Independent acceptance, observed recovery and owner release decision required.' },
  { number: 56, title: 'Intelligent legal drafting studio', pa: 'ਕਾਨੂੰਨੀ ਡਰਾਫਟਿੰਗ ਸਟੂਡੀਓ', description: 'Rehearse fictional drafting templates with review checks.', href: '/drafting-studio', status: 'Partially implemented', acceptance: 'Qualified review of documents and commercial approval pending.' },
  { number: 57, title: 'Digital advocate diary', pa: 'ਵਕੀਲ ਦੀ ਡਿਜ਼ੀਟਲ ਡਾਇਰੀ', description: 'Study synthetic cause-list and hearing schedules.', href: '/advocate-diary', status: 'Partially implemented', acceptance: 'Real-data privacy, legal and local workflow review pending.' },
  { number: 58, title: 'FIR and charge-sheet intelligence', pa: 'ਐਫਆਈਆਰ ਅਤੇ ਚਲਾਨ ਦਾ ਅਧਿਐਨ', description: 'Compare fictional police-report dossiers and timelines.', href: '/fir-evidence-analysis', status: 'Partially implemented', acceptance: 'Verified legal and document-analysis review pending.' },
  { number: 59, title: 'Evidence and contradiction analysis', pa: 'ਸਬੂਤ ਅਤੇ ਵਿਰੋਧਾਭਾਸ ਦੀ ਜਾਂਚ', description: 'Compare record versions, witness material and electronic-record questions.', href: '/fir-evidence-analysis', status: 'Partially implemented', acceptance: 'Independent legal and evidence-analysis review pending.' },
  { number: 60, title: 'Virtual courtroom simulator', pa: 'ਅਦਾਲਤੀ ਅਭਿਆਸ ਸਿਮੂਲੇਟਰ', description: 'Rehearse branching fictional Punjab courtroom scenarios.', href: '/courtroom-simulator', status: 'Partially implemented', acceptance: 'Legal review of scenarios and independent learning evaluation pending.' },
  { number: 61, title: 'Digital chamber management', pa: 'ਡਿਜ਼ੀਟਲ ਚੈਂਬਰ ਪ੍ਰਬੰਧਨ', description: 'Study fictional matter delegation and team roles without client data.', href: '/chamber-workspace', status: 'Partially implemented', acceptance: 'Privacy, live workflow and owner approval pending.' },
  { number: 62, title: 'Court procedure and document automation', pa: 'ਅਦਾਲਤੀ ਪ੍ਰਕਿਰਿਆ ਅਤੇ ਦਸਤਾਵੇਜ਼ ਆਟੋਮੇਸ਼ਨ', description: 'Use draft procedural checklists and non-filing-ready study briefs.', href: '/court-workflows', status: 'Partially implemented', acceptance: 'Local workflow and statutory review pending.' },
  { number: 63, title: 'Advanced legal tutor and verification', pa: 'ਉੱਨਤ ਕਾਨੂੰਨੀ ਅਧਿਆਪਕ ਅਤੇ ਤਸਦੀਕ', description: 'Rehearse issue spotting and verification with the local fictional tutor.', href: '/practice-tutor#phase63-tutor-verifier', status: 'Partially implemented', acceptance: 'Qualified benchmark, legal and language review pending; live AI approval remains open.' },
  { number: 64, title: 'Professional courses and institutional plans', pa: 'ਪੇਸ਼ਾਵਰ ਕੋਰਸ ਅਤੇ ਸੰਸਥਾਗਤ ਯੋਜਨਾਵਾਂ', description: 'Inspect proposed access models and synthetic tier settings.', href: '/chamber-workspace', status: 'Partially implemented', acceptance: 'Commercial, ethics, security and owner approval pending; no live payments.' },
  { number: 65, title: 'Commercial readiness, privacy and quality assurance', pa: 'ਵਪਾਰਕ ਤਿਆਰੀ, ਗੋਪਨੀਯਤਾ ਅਤੇ ਗੁਣਵੱਤਾ ਜਾਂਚ', description: 'Inspect the pre-production acceptance gate and remaining holds.', href: '/release-readiness', status: 'Partially implemented', acceptance: 'Independent evidence and explicit owner release decision required; launch remains blocked.' },
]);

export const ROADMAP_GROUPS = deepFreeze([
  { first: 41, last: 45, id: 'research', title: 'Legal research and citation tools' },
  { first: 46, last: 50, id: 'updates', title: 'Punjab updates, language and topic hubs' },
  { first: 51, last: 55, id: 'verification', title: 'Academy integration and verification' },
  { first: 56, last: 65, id: 'professional', title: 'Professional practice workspaces and release readiness' },
] as const);

/** A learning checklist, not a prescribed statutory or local office workflow. */
export const LEARNING_BENCH_STEPS = deepFreeze([
  { title: 'Identify the record', pa: 'ਰਿਕਾਰਡ ਦੀ ਪਛਾਣ', question: 'Which document or exhibit is being relied on, and what is missing?', href: '/evidence-workbench' },
  { title: 'Compare the accounts', pa: 'ਬਿਆਨਾਂ ਦੀ ਤੁਲਨਾ', question: 'Do the fictional FIR, statements and other records agree? Mark the precise difference.', href: '/fir-evidence-analysis' },
  { title: 'Check the governing law', pa: 'ਲਾਗੂ ਕਾਨੂੰਨ ਦੀ ਜਾਂਚ', question: 'Which statute, version and source need checking before drawing a conclusion?', href: '/law-comparison' },
  { title: 'Rehearse the argument', pa: 'ਬਹਿਸ ਦਾ ਅਭਿਆਸ', question: 'Can you explain the record, its limits and unresolved questions in a fictional hearing?', href: '/courtroom-simulator' },
] as const);
