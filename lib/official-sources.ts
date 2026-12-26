/**
 * Official legal source links (extracted from lib/legal-data.ts so the site
 * footer does not pull the full legal-data corpus into every page bundle).
 */
export interface AuthoritativeSource {
  name: string;
  category: string;
  url: string;
  scope: string;
}

// Frozen below: no caller can inject a bogus 'official' source or
// rewrite a listed URL on the shared constant. Declared type preserved.
export const OFFICIAL_AUTHORITATIVE_SOURCES: AuthoritativeSource[] = Object.freeze([
  {
    name: 'India Code (Legislative Department)',
    category: 'Central Bare Acts & Commencement Notifications',
    url: 'https://www.indiacode.nic.in/',
    scope: 'Official text of BNS 2023, BNSS 2023, BSA 2023, IPC 1860, CrPC 1973, NDPS Act, NI Act.',
  },
  {
    name: 'Supreme Court of India',
    category: 'Apex Precedents & Daily Orders',
    url: 'https://www.sci.gov.in/',
    scope: 'Authoritative judgments, Neutral Citations, e-SCR reports, and practice directions.',
  },
  {
    name: 'Punjab and Haryana High Court, Chandigarh',
    category: 'High Court Rules, Orders & Judgments',
    url: 'https://highcourtchd.gov.in/',
    scope: 'High Court Rules & Orders (Vol. III & IV Criminal), cause lists, bail orders, and roster.',
  },
  {
    name: 'District Court Sangrur (eCourts)',
    category: 'District & Sessions Division',
    url: 'https://sangrur.dcourts.gov.in/',
    scope: 'Sessions & Judicial Magistrate courts, Sunam & Dhuri sub-divisions, daily cause lists.',
  },
  {
    name: 'eCourts India Services',
    category: 'Case Status & Orders Verification',
    url: 'https://services.ecourts.gov.in/',
    scope: 'CNR verification, order sheet downloads, and court complex schedules across Punjab.',
  },
  {
    name: 'eGazette of India',
    category: 'Statutory Notifications',
    url: 'https://egazette.gov.in/',
    scope: 'Commencement notifications (01 July 2024 criminal law commencement) and amendments.',
  },
].map((source) => Object.freeze(source))) as AuthoritativeSource[];
