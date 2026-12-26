/**
 * Slim sample-judgment fixtures extracted verbatim from lib/legal-data.ts.
 *
 * Client-reachable judgment surfaces import SAMPLE_JUDGMENTS (and the
 * JudgmentRecord / JudgmentDocumentClass types) from here so they do not
 * pull the whole lib/legal-data module graph (academy lesson bodies +
 * curriculum-phase03, ~1 MB source) into First Load JS. Record content,
 * wording, counts and verification/Level wording are unchanged;
 * lib/legal-data.ts re-exports these symbols for existing importers.
 */

export type JudgmentDocumentClass =
  | 'judgment'
  | 'daily_order'
  | 'circular'
  | 'statutory_amendment'
  | 'commencement_notification';

export interface JudgmentRecord {
  id: string;
  slug: string;
  caseTitle: string;
  citation: string;
  courtName: string;
  bench: string;
  decisionDate: string;
  statutes: string[];
  headnote: string;
  headnotePa: string;
  headnoteHi: string;
  fullSummary: string;
  pdfUrl?: string;
  officialSourceUrl: string;
  status: 'draft' | 'published' | 'archived';
  isSample: boolean;
  documentClass?: JudgmentDocumentClass;
  caseNumbers?: string[];
  orderSeries?: string;
  sourcePostingDate?: string;
  academyPublicationDate?: string;
  gazettePublicationDate?: string;
  commencementDate?: string;
  effectiveDate?: string;
  contentHash?: string;
  revisionNumber?: number;
  affectedLessonSlugs?: string[];
  withdrawalReason?: string;
}

export const SAMPLE_JUDGMENTS: JudgmentRecord[] = [
  {
    id: 'sample-j-01',
    slug: 'sample-bnss-section-531-transitional-applicability',
    caseTitle: '[Sample Case Entry - Replace via Admin] Transitional Applicability of BNSS 2023 vs CrPC 1973 to Pending Proceedings',
    citation: '[Sample Citation - Replace via Admin]',
    courtName: 'Punjab and Haryana High Court, Chandigarh',
    bench: '[Sample Bench - Verify & Enter via Owner Admin Studio]',
    decisionDate: '2024-07-15',
    statutes: ['Sec. 531 BNSS 2023', 'Sec. 484 CrPC 1973', 'Article 20(1) Constitution'],
    headnote: '[Sample Educational Headnote — Replace with Owner-Verified Judgment] Illustrates the structured headnote format for transitional-law rulings examining how Section 531(2)(a) BNSS preserves CrPC 1973 for inquiries, trials, investigations, and appeals pending immediately prior to 01 July 2024, while distinguishing post-commencement procedural applications.',
    headnotePa: '[ਨਮੂਨਾ ਹੈੱਡਨੋਟ — ਐਡਮਿਨ ਰਾਹੀਂ ਤਸਦੀਕਸ਼ੁਦਾ ਫੈਸਲਾ ਦਰਜ ਕਰੋ] ਧਾਰਾ 531 BNSS 2023 ਅਧੀਨ 01 ਜੁਲਾਈ 2024 ਤੋਂ ਪਹਿਲਾਂ ਪੈਂਡਿੰਗ ਮੁਕੱਦਮਿਆਂ ਉੱਤੇ CrPC 1973 ਦੀ ਲਾਗੂ-ਪਣ ਦਾ ਢਾਂਚਾ ਦਰਸਾਉਂਦਾ ਹੈ।',
    headnoteHi: '[नमूना हेडनोट — एडमिन द्वारा सत्यापित निर्णय दर्ज करें] धारा 531 BNSS 2023 के अंतर्गत लंबित कार्यवाहियों पर CrPC 1973 के लागू होने का प्रारूप।',
    fullSummary: 'NOTICE: This is a clearly labeled structural sample record created so the Daily Judgments Portal demonstrates all required legal fields (Case Title, Neutral/Reporter Citation, Court, Bench, Decision Date, Statutory Tags, Trilingual Headnotes, Official Source Link, and PDF URL) without fabricating any real judicial citation. The Sole Owner can publish verified Supreme Court of India and Punjab & Haryana High Court judgments directly from the Owner Administration Studio (/admin).',
    officialSourceUrl: 'https://highcourtchd.gov.in/',
    status: 'published',
    isSample: true,
  },
  {
    id: 'sample-j-02',
    slug: 'sample-ndps-section-52a-inventory-sampling-checklist',
    caseTitle: '[Sample Case Entry - Replace via Admin] Mandatory Inventory Certification & Representative Sampling under Section 52A NDPS Act',
    citation: '[Sample Citation - Replace via Admin]',
    courtName: 'Supreme Court of India',
    bench: '[Sample Bench - Verify & Enter via Owner Admin Studio]',
    decisionDate: '2024-08-01',
    statutes: ['Sec. 52A NDPS Act', 'Sec. 37 NDPS Act', 'Sec. 42 NDPS Act'],
    headnote: '[Sample Educational Headnote — Replace with Owner-Verified Judgment] Demonstrates the Daily Judgments summary layout for NDPS compliance jurisprudence covering Magistrate-certified inventory, representative sampling, and chain of custody from Police Malkhana to FSL.',
    headnotePa: '[ਨਮੂਨਾ ਹੈੱਡਨੋਟ — ਐਡਮਿਨ ਰਾਹੀਂ ਤਸਦੀਕਸ਼ੁਦਾ ਫੈਸਲਾ ਦਰਜ ਕਰੋ] NDPS ਐਕਟ ਦੀ ਧਾਰਾ 52A ਅਧੀਨ ਮੈਜਿਸਟ੍ਰੇਟ ਇਨਵੈਂਟਰੀ ਅਤੇ ਸੈਂਪਲਿੰਗ ਦੀ ਜਾਂਚ ਦਾ ਨਮੂਨਾ।',
    headnoteHi: '[नमूना हेडनोट — एडमिन द्वारा सत्यापित निर्णय दर्ज करें] NDPS अधिनियम की धारा 52A के तहत मजिस्ट्रेट प्रमाणित नमूनाकरण प्रारूप।',
    fullSummary: 'NOTICE: Placeholder demonstration record following CLPA Rule 9 (Zero Fabrication Policy). No real party names, reporter volume numbers, or case numbers have been invented. Use the Owner Administration Studio (/admin) to ingest and approve verified judgments from sci.gov.in and highcourtchd.gov.in.',
    officialSourceUrl: 'https://www.sci.gov.in/',
    status: 'published',
    isSample: true,
  },
  {
    id: 'sample-j-03',
    slug: 'sample-bnss-section-47-written-grounds-of-arrest',
    caseTitle: '[Sample Case Entry - Replace via Admin] Communication of Written Grounds of Arrest & Remand Scrutiny under Article 22(1) and BNSS',
    citation: '[Sample Citation - Replace via Admin]',
    courtName: 'Supreme Court of India',
    bench: '[Sample Bench - Verify & Enter via Owner Admin Studio]',
    decisionDate: '2024-09-10',
    statutes: ['Sec. 47 BNSS 2023', 'Sec. 187 BNSS 2023', 'Article 22(1) Constitution'],
    headnote: '[Sample Educational Headnote — Replace with Owner-Verified Judgment] Illustrates structured precedent indexing for remand and liberty cases concerning communication of written grounds of arrest and Magistrate duty at first production.',
    headnotePa: '[ਨਮੂਨਾ ਹੈੱਡਨੋਟ — ਐਡਮਿਨ ਰਾਹੀਂ ਤਸਦੀਕਸ਼ੁਦਾ ਫੈਸਲਾ ਦਰਜ ਕਰੋ] ਧਾਰਾ 47 BNSS ਅਤੇ ਸੰਵਿਧਾਨ ਦੀ ਧਾਰਾ 22(1) ਅਧੀਨ ਗ੍ਰਿਫ਼ਤਾਰੀ ਦੇ ਲਿਖਤੀ ਕਾਰਨ ਦੇਣ ਸਬੰਧੀ ਢਾਂਚਾ।',
    headnoteHi: '[नमूना हेडनोट — एडमिन द्वारा सत्यापित निर्णय दर्ज करें] धारा 47 BNSS एवं अनुच्छेद 22(1) के अंतर्गत गिरफ्तारी के लिखित आधार संबंधी प्रारूप।',
    fullSummary: 'NOTICE: Placeholder demonstration record following CLPA Rule 9 (Zero Fabrication Policy). Replace via the Owner Administration Studio (/admin) with verified neutral citation and official PDF URL.',
    officialSourceUrl: 'https://www.sci.gov.in/',
    status: 'published',
    isSample: true,
  },
];

// Shared catalogue data is read-only at runtime: a caller mutating an entry
// (e.g. clearing a sample/verification marker) must not rewrite it for every
// other surface. Types stay as declared for existing importers.
function deepFreezeCatalogue(value: unknown): void {
  const seen = new Set<object>();
  const stack: unknown[] = [value];
  while (stack.length > 0) {
    const current = stack.pop();
    if (!current || typeof current !== 'object' || seen.has(current)) continue;
    seen.add(current);
    for (const nested of Object.values(current)) stack.push(nested);
    Object.freeze(current);
  }
}
deepFreezeCatalogue(SAMPLE_JUDGMENTS);
