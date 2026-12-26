import { ACADEMY_COURSES, type JudgmentDocumentClass } from '@/lib/legal-data';
import { sanitizeFirestoreId } from '@/lib/governance';
import {
  DOCUMENT_CLASS_LABELS,
  OFFICIAL_COURT_ADAPTERS,
  OFFICIAL_COURT_DESK_TABS,
  READER_ALERT_TOPIC_OPTIONS,
  derivePublicAdapterStatus,
  filterConfiguredCourtTabs,
  type AdapterCircuitState,
  type AdapterExecutionMode,
  type AdapterHealthStatus,
  type CourtDeskTabKey,
  type OfficialCourtAdapter,
  type PublicCourtStatusRecord,
  type ReaderAlertSubscription,
} from '@/lib/phase08/court-adapter-constants';

// Client-reachable constants/helpers live in the slim court-adapter-constants
// module (no lib/legal-data graph); re-exported here so existing server/other
// imports keep working unchanged.
export {
  DOCUMENT_CLASS_LABELS,
  OFFICIAL_COURT_ADAPTERS,
  OFFICIAL_COURT_DESK_TABS,
  READER_ALERT_TOPIC_OPTIONS,
  derivePublicAdapterStatus,
  filterConfiguredCourtTabs,
};
export type {
  AdapterCircuitState,
  AdapterExecutionMode,
  AdapterHealthStatus,
  CourtDeskTabKey,
  OfficialCourtAdapter,
  PublicCourtStatusRecord,
  ReaderAlertSubscription,
};

export type IntakeReviewStatus =
  | 'staged_pending_review'
  | 'revision_queued'
  | 'duplicate_skipped'
  | 'approved_published'
  | 'rejected'
  | 'withdrawn';

export interface NormalizedIntakePayload {
  intakeId: string;
  adapterId: string;
  tabKey: Exclude<CourtDeskTabKey, 'all'>;
  courtCode: string;
  courtName: string;
  documentClass: JudgmentDocumentClass;
  slug: string;
  caseTitle: string;
  citation: string;
  caseNumbers: string[];
  orderSeries?: string;
  bench: string;
  decisionDate: string;
  sourcePostingDate?: string;
  academyPublicationDate?: string;
  gazettePublicationDate?: string;
  commencementDate?: string;
  effectiveDate?: string;
  statutes: string[];
  headnote: string;
  headnotePa?: string;
  headnoteHi?: string;
  fullSummary: string;
  officialSourceUrl: string;
  pdfUrl?: string;
  contentHash: string;
  canonicalKey: string;
  revisionNumber: number;
  isSample: boolean;
  affectedLessonSlugs: string[];
  intakeStatus: IntakeReviewStatus;
  supersededIntakeId?: string;
  rejectionReason?: string;
  withdrawalReason?: string;
}

export interface AdapterExecutionLock {
  adapterId: string;
  holderId: string;
  acquiredAtMs: number;
  expiresAtMs: number;
}

// Exact official hosts only. An arbitrary subdomain of an official domain
// (attacker.sci.gov.in, other.dcourts.gov.in) is not an official source, and
// a suffix match must never be used to claim one.
export const APPROVED_OFFICIAL_DESTINATION_HOSTS: readonly string[] = Object.freeze([
  'sci.gov.in',
  'www.sci.gov.in',
  'api.sci.gov.in',
  'main.sci.gov.in',
  'digiscr.sci.gov.in',
  'highcourtchd.gov.in',
  'ecourts.gov.in',
  'judgments.ecourts.gov.in',
  'sangrur.dcourts.gov.in',
  'dcourts.gov.in',
  'indiacode.nic.in',
  'www.indiacode.nic.in',
  'egazette.gov.in',
  'mha.gov.in',
  'www.mha.gov.in',
  'punjab.gov.in',
  'www.punjab.gov.in',
  'legislative.gov.in',
  'www.legislative.gov.in',
]);

const OFFICIAL_HOST_SET: ReadonlySet<string> = new Set(APPROVED_OFFICIAL_DESTINATION_HOSTS);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function boundedText(value: unknown, max: number): string | null {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= max ? value : null;
}

export function isPrivateOrLoopbackHostname(hostname: string): boolean {
  if (typeof hostname !== 'string') return true;
  const host = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (!host) return true;
  if (
    host === 'localhost' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.localhost')
  ) {
    return true;
  }

  // Literal IPv4 detection & private RFC1918/link-local/loopback checks
  const ipv4Match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (ipv4Match) {
    const octets = ipv4Match.slice(1).map((v) => Number(v));
    const [a, b] = octets;
    if (octets.some((o) => o < 0 || o > 255)) return true;
    // Block ALL raw IPv4 destinations for official court SSRF defence, while classifying private ranges explicitly
    if (a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)) {
      return true;
    }
    return true;
  }

  // Encoded IPv4 forms (hex, octal, single-integer) are raw IP destinations.
  if (/^0x[0-9a-f]+$/.test(host) || /^\d+$/.test(host) ||
      /^[0-9]+(\.[0-9]+)+$/.test(host) || /^[0-9a-f]*:[0-9a-f:]*$/.test(host)) {
    return true;
  }

  // IPv6 loopback / link-local / ULA / IPv4-mapped
  if (
    host.includes(':') &&
    (host === '::1' ||
      host === '::' ||
      host.startsWith('fe80:') ||
      host.startsWith('fc00:') ||
      host.startsWith('fd') ||
      host.includes('::ffff:'))
  ) {
    return true;
  }

  return false;
}

export function isHostAllowlisted(hostname: string): boolean {
  if (typeof hostname !== 'string') return false;
  const normalized = hostname.trim().toLowerCase().replace(/\.$/, '');
  return OFFICIAL_HOST_SET.has(normalized);
}

export function verifyOfficialDestination(rawUrl: string): {
  ok: boolean;
  normalizedUrl?: string;
  hostname?: string;
  reason?: string;
} {
  if (typeof rawUrl !== 'string') {
    return { ok: false, reason: 'URL is required and must be 600 characters or fewer.' };
  }
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 600) {
    return { ok: false, reason: 'URL is required and must be 600 characters or fewer.' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, reason: 'URL could not be parsed as a valid web address.' };
  }

  if (parsed.protocol !== 'https:') {
    return {
      ok: false,
      reason: 'Only encrypted HTTPS official destinations are permitted (HTTP/file/javascript schemes rejected).',
    };
  }

  if (parsed.username || parsed.password) {
    return { ok: false, reason: 'URLs containing embedded user credentials are prohibited.' };
  }

  if (parsed.port && parsed.port !== '443') {
    return { ok: false, reason: 'Non-standard network ports are blocked on official court destinations.' };
  }

  if (isPrivateOrLoopbackHostname(parsed.hostname)) {
    return {
      ok: false,
      reason: 'Private, loopback, link-local, metadata, or raw IP destinations are blocked (SSRF protection).',
    };
  }

  if (!isHostAllowlisted(parsed.hostname)) {
    return {
      ok: false,
      reason: `Host "${parsed.hostname}" is not in the approved official Indian court/statutory registry.`,
    };
  }

  return {
    ok: true,
    normalizedUrl: parsed.toString(),
    hostname: parsed.hostname.toLowerCase(),
  };
}

export function canAutomateSourceAdapter(adapter: OfficialCourtAdapter): boolean {
  try {
    if (!isRecord(adapter)) return false;
    const enabled = adapter.enabled;
    const allowAutomation = adapter.allowAutomation;
    const mode = adapter.mode;
    const circuitState = adapter.circuitState;
    const baseUrl = adapter.baseUrl;
    return (
      enabled === true &&
      allowAutomation === true &&
      (mode === 'official_feed' || mode === 'manual_manifest') &&
      (circuitState === 'closed' || circuitState === 'half_open') &&
      typeof baseUrl === 'string' &&
      verifyOfficialDestination(baseUrl).ok
    );
  } catch {
    return false;
  }
}

export function computeIstLookbackWindow(
  referenceDate: Date = new Date(),
  lookbackDays = 2
): { fromDateIst: string; toDateIst: string; istTimestampLabel: string; midnightRolloverSafe: boolean } {
  if (!(referenceDate instanceof Date) || !Number.isFinite(referenceDate.getTime()) ||
      typeof lookbackDays !== 'number' || !Number.isFinite(lookbackDays)) {
    throw new RangeError('Invalid lookback window input');
  }
  const clampedDays = Math.max(1, Math.min(30, Math.floor(lookbackDays)));
  const istOffsetMs = 330 * 60 * 1000; // Asia/Kolkata UTC+05:30
  const istNow = new Date(referenceDate.getTime() + istOffsetMs);
  const istStart = new Date(istNow.getTime() - clampedDays * 24 * 60 * 60 * 1000);

  const fmtDate = (d: Date) =>
    `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
  const fmtStamp = (d: Date) =>
    `${fmtDate(d)} ${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')} IST`;

  return {
    fromDateIst: fmtDate(istStart),
    toDateIst: fmtDate(istNow),
    istTimestampLabel: fmtStamp(istNow),
    midnightRolloverSafe: clampedDays >= 2,
  };
}

export function computeBackoffDelaySeconds(consecutiveFailures: number): number {
  if (typeof consecutiveFailures !== 'number' || !Number.isFinite(consecutiveFailures) ||
      consecutiveFailures <= 0) return 0;
  return Math.min(3600, 30 * 2 ** Math.max(0, Math.floor(consecutiveFailures) - 1));
}

export function acquireAdapterLock(
  locks: Map<string, AdapterExecutionLock>,
  adapterId: string,
  holderId: string,
  nowMs: number = Date.now(),
  ttlMs = 300_000
): { acquired: boolean; reason?: string } {
  if (!(locks instanceof Map) || !boundedText(adapterId, 128) || !boundedText(holderId, 128) ||
      typeof nowMs !== 'number' || !Number.isFinite(nowMs) || nowMs < 0 ||
      typeof ttlMs !== 'number' || !Number.isFinite(ttlMs) || ttlMs <= 0) {
    return { acquired: false, reason: 'Invalid adapter lock request.' };
  }
  const boundedTtlMs = Math.min(ttlMs, 3_600_000);
  let existing: AdapterExecutionLock | undefined;
  try {
    existing = locks.get(adapterId);
  } catch {
    return { acquired: false, reason: 'Adapter lock store is unavailable.' };
  }
  if (existing !== undefined) {
    // A malformed stored lock is never silently stolen.
    if (!isRecord(existing) ||
        typeof existing.expiresAtMs !== 'number' || !Number.isFinite(existing.expiresAtMs) ||
        typeof existing.holderId !== 'string' || existing.holderId.trim().length === 0) {
      return { acquired: false, reason: 'Existing adapter lock is malformed; refusing to overwrite it.' };
    }
    if (existing.expiresAtMs > nowMs && existing.holderId !== holderId) {
      return {
        acquired: false,
        reason: 'Adapter is already locked by another holder.',
      };
    }
  }
  locks.set(adapterId, {
    adapterId,
    holderId,
    acquiredAtMs: nowMs,
    expiresAtMs: nowMs + boundedTtlMs,
  });
  return { acquired: true };
}

export function evaluateAdapterHealthAlert(adapter: OfficialCourtAdapter): {
  alertLevel: 'ok' | 'warning' | 'critical';
  message: string;
} {
  let circuitState: unknown;
  let healthStatus: unknown;
  let consecutiveFailures: unknown;
  let maxRetries: unknown;
  let shortLabel: string;
  let mode: unknown;
  try {
    if (!isRecord(adapter)) throw new Error('malformed');
    circuitState = adapter.circuitState;
    healthStatus = adapter.healthStatus;
    consecutiveFailures = adapter.consecutiveFailures;
    maxRetries = adapter.maxRetries;
    shortLabel = boundedText(adapter.shortLabel, 120) ?? 'Court adapter';
    mode = adapter.mode;
  } catch {
    return { alertLevel: 'critical', message: 'Court adapter status is malformed.' };
  }
  const failuresValid = typeof consecutiveFailures === 'number' &&
    Number.isInteger(consecutiveFailures) && consecutiveFailures >= 0;
  const retriesValid = typeof maxRetries === 'number' &&
    Number.isInteger(maxRetries) && maxRetries >= 0;
  const failures = failuresValid ? (consecutiveFailures as number) : 0;
  const knownHealth = healthStatus === 'healthy' || healthStatus === 'degraded' ||
    healthStatus === 'offline' || healthStatus === 'circuit_open';
  const knownCircuit = circuitState === 'closed' || circuitState === 'half_open' ||
    circuitState === 'open';
  if (!knownHealth || !knownCircuit || !failuresValid || !retriesValid) {
    return {
      alertLevel: 'critical',
      message: `${shortLabel}: Connector status is malformed and cannot be reported healthy.`,
    };
  }
  if (circuitState === 'open' || healthStatus === 'circuit_open' ||
      (maxRetries as number) > 0 && failures >= (maxRetries as number)) {
    return {
      alertLevel: 'critical',
      message: `${shortLabel}: Circuit breaker open after ${failures} consecutive failure(s). Next retry in ${computeBackoffDelaySeconds(failures)}s.`,
    };
  }
  if (healthStatus === 'degraded' || healthStatus === 'offline' || failures > 0) {
    return {
      alertLevel: 'warning',
      message: `${shortLabel}: Connector status "${healthStatus}" (${failures} failure(s)).`,
    };
  }
  return {
    alertLevel: 'ok',
    message:
      mode === 'link_manual'
        ? `${shortLabel}: Manual verification desk active (automation disabled by default).`
        : `${shortLabel}: Connector healthy.`,
  };
}

// Pure-TypeScript FIPS 180-4 SHA-256 so canonical hashing runs identically in Browser, Edge, Node, and Bun
const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

export function computeCanonicalSha256Hex(input: string): string {
  if (typeof input !== 'string' || input.length > 1_000_000) {
    throw new RangeError('Canonical hash input is malformed or oversized');
  }
  const bytes = new TextEncoder().encode(input);
  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(bytes, 0);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  const H = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ]);
  const w = new Uint32Array(64);
  const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n));

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i += 1) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i += 1) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let [a, b, c, d, e, f, g, h] = H;
    for (let i = 0; i < 64; i += 1) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    H[0] = (H[0] + a) >>> 0;
    H[1] = (H[1] + b) >>> 0;
    H[2] = (H[2] + c) >>> 0;
    H[3] = (H[3] + d) >>> 0;
    H[4] = (H[4] + e) >>> 0;
    H[5] = (H[5] + f) >>> 0;
    H[6] = (H[6] + g) >>> 0;
    H[7] = (H[7] + h) >>> 0;
  }

  return Array.from(H)
    .map((x) => x.toString(16).padStart(8, '0'))
    .join('');
}

const DOCUMENT_CLASSES: ReadonlySet<string> = new Set([
  'judgment', 'daily_order', 'circular', 'statutory_amendment', 'commencement_notification',
]);

function validCalendarDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) && new Date(parsed).toISOString().slice(0, 10) === value;
}

export function buildCanonicalIdentityKey(input: {
  courtCode: string;
  documentClass: JudgmentDocumentClass;
  citation: string;
  caseNumbers?: string[];
  decisionDate: string;
}): string {
  let courtCode: unknown;
  let documentClass: unknown;
  let citation: unknown;
  let caseNumbers: unknown;
  let decisionDate: unknown;
  try {
    if (!isRecord(input)) throw new Error('malformed');
    courtCode = input.courtCode;
    documentClass = input.documentClass;
    citation = input.citation;
    caseNumbers = input.caseNumbers;
    decisionDate = input.decisionDate;
  } catch {
    throw new RangeError('Malformed canonical identity input');
  }
  if (!boundedText(courtCode, 64) || typeof documentClass !== 'string' ||
      !DOCUMENT_CLASSES.has(documentClass) || !validCalendarDate(decisionDate) ||
      (citation !== undefined && (typeof citation !== 'string' || citation.length > 512)) ||
      (caseNumbers !== undefined &&
        (!Array.isArray(caseNumbers) || caseNumbers.length > 20 ||
         !caseNumbers.every((c) => typeof c === 'string' && c.length <= 256)))) {
    throw new RangeError('Malformed canonical identity input');
  }
  const norm = (value: string) => value.trim().toUpperCase().replace(/[^A-Z0-9]+/g, '');
  const firstCaseNumber = Array.isArray(caseNumbers)
    ? caseNumbers.find((c) => typeof c === 'string' && c.trim().length > 0)
    : undefined;
  const primaryRef = firstCaseNumber
    ? norm(firstCaseNumber as string)
    : norm(typeof citation === 'string' ? citation : '');
  // A blank primary reference would collide unrelated decisions on one key.
  if (!primaryRef || !norm(courtCode as string)) {
    throw new RangeError('Canonical identity requires a citation or case number');
  }
  return `${norm(courtCode as string)}|${documentClass}|${primaryRef}|${decisionDate}`;
}

export function flagAffectedLessonsForReview(input: {
  statutes: string[];
  caseTitle: string;
  headnote: string;
}): string[] {
  let statutes: string[];
  let caseTitle: string;
  let headnote: string;
  try {
    if (!isRecord(input)) return [];
    const rawStatutes = input.statutes;
    const rawTitle = input.caseTitle;
    const rawHeadnote = input.headnote;
    if (!Array.isArray(rawStatutes) || rawStatutes.length > 20 ||
        !rawStatutes.every((v) => typeof v === 'string' && v.length <= 300) ||
        typeof rawTitle !== 'string' || rawTitle.length > 2000 ||
        typeof rawHeadnote !== 'string' || rawHeadnote.length > 20000) {
      return [];
    }
    statutes = [...rawStatutes];
    caseTitle = rawTitle;
    headnote = rawHeadnote;
  } catch {
    return [];
  }
  const haystack = `${caseTitle} ${headnote} ${statutes.join(' ')}`.toLowerCase();
  const statuteTokens = statutes
    .flatMap((statute) => statute.toLowerCase().split(/[^a-z0-9]+/))
    .filter((tok) => tok.length >= 2 && !['sec', 'section', 'act', 'of', 'the', 'and'].includes(tok));
  const matchedSlugs: string[] = [];

  for (const course of ACADEMY_COURSES) {
    for (const lesson of course.lessons) {
      const lessonCorpus = `${lesson.title} ${lesson.governingStatute} ${lesson.summary}`.toLowerCase();

      const hits = statuteTokens.filter((tok) => lessonCorpus.includes(tok));
      const keywordBoost =
        (haystack.includes('52a') && lessonCorpus.includes('52a')) ||
        (haystack.includes('531') && lessonCorpus.includes('531')) ||
        (haystack.includes('bail') && lessonCorpus.includes('bail')) ||
        (haystack.includes('remand') && lessonCorpus.includes('remand')) ||
        (haystack.includes('superdari') && lessonCorpus.includes('supurdari')) ||
        (haystack.includes('138') && lessonCorpus.includes('138'));

      if (hits.length >= 2 || keywordBoost) {
        matchedSlugs.push(lesson.slug);
      }
    }
  }

  return Array.from(new Set(matchedSlugs)).slice(0, 10);
}

export interface RawIntakeEntryInput {
  adapterId: string;
  documentClass: JudgmentDocumentClass;
  caseTitle: string;
  citation: string;
  caseNumbers?: string[];
  orderSeries?: string;
  bench: string;
  decisionDate: string;
  sourcePostingDate?: string;
  academyPublicationDate?: string;
  gazettePublicationDate?: string;
  commencementDate?: string;
  effectiveDate?: string;
  statutes: string[];
  headnote: string;
  headnotePa?: string;
  headnoteHi?: string;
  fullSummary: string;
  officialSourceUrl: string;
  pdfUrl?: string;
  isSample?: boolean;
  revisionNumber?: number;
}

export function academyDay(now = new Date()) {
  return new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(now);
}
// Exact hosts each adapter may claim as its official source. A URL on some
// other official host (e.g. eGazette under the SCI adapter) must not be
// relabelled as that court's judgment source.
const ADAPTER_OFFICIAL_HOSTS: Readonly<Record<string, ReadonlySet<string>>> = {
  'sci-daily-judgments': new Set(['sci.gov.in', 'www.sci.gov.in', 'api.sci.gov.in', 'main.sci.gov.in', 'digiscr.sci.gov.in']),
  'phhc-orders-judgments': new Set(['highcourtchd.gov.in']),
  'ecourts-sangrur-sunam': new Set(['sangrur.dcourts.gov.in', 'ecourts.gov.in', 'judgments.ecourts.gov.in', 'dcourts.gov.in']),
  'indiacode-central-acts': new Set(['indiacode.nic.in', 'www.indiacode.nic.in']),
  'egazette-india-notifications': new Set(['egazette.gov.in']),
  'mha-bns-bnss-circulars': new Set(['mha.gov.in', 'www.mha.gov.in']),
};

export function normalizeIntakeEntrySync(
  raw: RawIntakeEntryInput
): { ok: true; item: NormalizedIntakePayload } | { ok: false; error: string } {
  // Snapshot every declared field exactly once; flipping getters must not
  // make the content hash, sample flag and stored item disagree.
  let f: Record<string, unknown>;
  try {
    if (!isRecord(raw)) return { ok: false, error: 'Intake entry is malformed.' };
    f = {
      adapterId: raw.adapterId, documentClass: raw.documentClass, caseTitle: raw.caseTitle,
      citation: raw.citation, caseNumbers: raw.caseNumbers, orderSeries: raw.orderSeries,
      bench: raw.bench, decisionDate: raw.decisionDate,
      sourcePostingDate: raw.sourcePostingDate, academyPublicationDate: raw.academyPublicationDate,
      gazettePublicationDate: raw.gazettePublicationDate, commencementDate: raw.commencementDate,
      effectiveDate: raw.effectiveDate, statutes: raw.statutes, headnote: raw.headnote,
      headnotePa: raw.headnotePa, headnoteHi: raw.headnoteHi, fullSummary: raw.fullSummary,
      officialSourceUrl: raw.officialSourceUrl, pdfUrl: raw.pdfUrl,
      isSample: raw.isSample, revisionNumber: raw.revisionNumber,
    };
  } catch {
    return { ok: false, error: 'Intake entry is malformed.' };
  }

  const adapter = typeof f.adapterId === 'string'
    ? OFFICIAL_COURT_ADAPTERS.find((a) => a.adapterId === f.adapterId)
    : undefined;
  if (!adapter) {
    return { ok: false, error: 'Unknown adapter ID.' };
  }
  if (typeof f.documentClass !== 'string' || !DOCUMENT_CLASSES.has(f.documentClass) ||
      !adapter.documentClasses.includes(f.documentClass as JudgmentDocumentClass)) {
    return { ok: false, error: 'Document class is not valid for this adapter.' };
  }
  const documentClass = f.documentClass as JudgmentDocumentClass;

  const adapterHosts = ADAPTER_OFFICIAL_HOSTS[adapter.adapterId];
  const destCheck = verifyOfficialDestination(f.officialSourceUrl as string);
  if (!destCheck.ok || !destCheck.normalizedUrl || !destCheck.hostname ||
      !adapterHosts?.has(destCheck.hostname)) {
    return { ok: false, error: 'Official source URL host does not match this adapter.' };
  }

  let pdfUrl: string | undefined;
  if (f.pdfUrl !== undefined && f.pdfUrl !== null && f.pdfUrl !== '') {
    if (typeof f.pdfUrl !== 'string') return { ok: false, error: 'PDF URL is malformed.' };
    if (f.pdfUrl.trim()) {
      const pdfCheck = verifyOfficialDestination(f.pdfUrl);
      if (!pdfCheck.ok || !pdfCheck.normalizedUrl || !pdfCheck.hostname ||
          !adapterHosts.has(pdfCheck.hostname)) {
        return { ok: false, error: 'PDF URL host does not match this adapter.' };
      }
      pdfUrl = pdfCheck.normalizedUrl;
    }
  }

  const requiredText = (value: unknown, maxInput: number): string | null =>
    typeof value === 'string' && value.length <= maxInput ? value.trim() : null;
  const optionalText = (value: unknown, maxInput: number): string | undefined | null => {
    if (value === undefined || value === null) return undefined;
    return typeof value === 'string' && value.length <= maxInput ? value.trim() : null;
  };
  const caseTitleRaw = requiredText(f.caseTitle, 10000);
  const citationRaw = requiredText(f.citation, 10000);
  const benchRaw = requiredText(f.bench, 10000);
  const decisionDateRaw = requiredText(f.decisionDate, 64);
  const headnoteRaw = requiredText(f.headnote, 50000);
  const fullSummaryRaw = requiredText(f.fullSummary, 100000);
  const orderSeriesRaw = optionalText(f.orderSeries, 1000);
  const headnotePaRaw = optionalText(f.headnotePa, 50000);
  const headnoteHiRaw = optionalText(f.headnoteHi, 50000);
  if (caseTitleRaw === null || citationRaw === null || benchRaw === null ||
      decisionDateRaw === null || headnoteRaw === null || fullSummaryRaw === null ||
      orderSeriesRaw === null || headnotePaRaw === null || headnoteHiRaw === null) {
    return { ok: false, error: 'Intake text fields are malformed or oversized.' };
  }
  const caseTitle = caseTitleRaw.slice(0, 240);
  const citation = citationRaw.slice(0, 160);
  const bench = benchRaw.slice(0, 200);
  const decisionDate = decisionDateRaw;
  const headnote = headnoteRaw.slice(0, 4000);
  const fullSummary = fullSummaryRaw.slice(0, 16000);
  const orderSeries = orderSeriesRaw ? orderSeriesRaw.slice(0, 80) : undefined;
  const headnotePa = headnotePaRaw ? headnotePaRaw.slice(0, 4000) : undefined;
  const headnoteHi = headnoteHiRaw ? headnoteHiRaw.slice(0, 4000) : undefined;

  const stringList = (value: unknown, maxEntry: number): string[] | null => {
    if (value === undefined || value === null) return [];
    if (!Array.isArray(value) || value.length > 50) return null;
    const out: string[] = [];
    for (const entry of value) {
      if (typeof entry !== 'string' || entry.length > maxEntry) return null;
      const trimmed = entry.trim();
      if (trimmed && !out.includes(trimmed)) out.push(trimmed);
    }
    return out.slice(0, 10);
  };
  const statutes = stringList(f.statutes, 300);
  const caseNumbers = stringList(f.caseNumbers, 160);
  if (statutes === null || caseNumbers === null) {
    return { ok: false, error: 'Statutes and case numbers must be bounded text lists.' };
  }

  if (caseTitle.length < 3 || citation.length < 3 || bench.length < 2 || decisionDate.length < 4) {
    return {
      ok: false,
      error: 'Case Title, Citation, Bench/Authority, and Decision Date are required.',
    };
  }
  if (statutes.length < 1 || headnote.length < 10 || fullSummary.length < 10) {
    return {
      ok: false,
      error: 'At least one Statute, a Headnote (>=10 chars), and a Summary (>=10 chars) are required.',
    };
  }

  const optionalDate = (value: unknown): string | undefined | null => {
    if (value === undefined || value === null || value === '') return undefined;
    if (typeof value !== 'string') return null;
    const trimmed = value.trim();
    return validCalendarDate(trimmed) ? trimmed : null;
  };
  const sourcePostingDate = optionalDate(f.sourcePostingDate);
  const academyPublicationDate = optionalDate(f.academyPublicationDate);
  const gazettePublicationDate = optionalDate(f.gazettePublicationDate);
  const commencementDate = optionalDate(f.commencementDate);
  const effectiveDate = optionalDate(f.effectiveDate);
  if (!validCalendarDate(decisionDate) || sourcePostingDate === null ||
      academyPublicationDate === null || gazettePublicationDate === null ||
      commencementDate === null || effectiveDate === null) {
    return { ok: false, error: 'Enter a valid calendar date (YYYY-MM-DD).' };
  }
  // A source cannot post a decision before the decision exists.
  if (sourcePostingDate !== undefined && sourcePostingDate < decisionDate) {
    return { ok: false, error: 'Source posting date cannot precede the decision date.' };
  }

  if (f.revisionNumber !== undefined &&
      (typeof f.revisionNumber !== 'number' || !Number.isInteger(f.revisionNumber) ||
       f.revisionNumber < 1 || f.revisionNumber > 1000000)) {
    return { ok: false, error: 'Revision number must be a positive integer.' };
  }
  const revisionNumber = f.revisionNumber ?? 1;
  const isSample = Boolean(f.isSample);

  const canonicalPayload = JSON.stringify({
    editorial: [caseTitle, citation, bench, fullSummary, headnote, statutes, pdfUrl, headnotePa, headnoteHi, orderSeries, sourcePostingDate, gazettePublicationDate, commencementDate, effectiveDate, isSample],
    courtCode: adapter.courtCode,
    documentClass,
    caseTitle: caseTitle.toLowerCase(),
    citation: citation.toLowerCase(),
    caseNumbers: caseNumbers.map((c) => c.toUpperCase()),
    decisionDate,
    statutes: statutes.map((s) => s.toLowerCase()),
    headnote: headnote.toLowerCase(),
    officialSourceUrl: destCheck.normalizedUrl,
  });

  const contentHash = computeCanonicalSha256Hex(canonicalPayload);
  const baseKey = buildCanonicalIdentityKey({
    courtCode: adapter.courtCode,
    documentClass,
    citation,
    caseNumbers,
    decisionDate,
  });

  const canonicalKey = orderSeries ? baseKey + '|' + computeCanonicalSha256Hex(orderSeries).slice(0, 16) : baseKey;

  const slug = 'decision-' + computeCanonicalSha256Hex(JSON.stringify([canonicalKey, orderSeries || '']));
  const intakeId = sanitizeFirestoreId(`intake-${slug.slice(0, 48)}-${contentHash.slice(0, 10)}`, 'intake');
  const affectedLessonSlugs = flagAffectedLessonsForReview({
    statutes,
    caseTitle,
    headnote,
  });

  return {
    ok: true,
    item: {
      intakeId,
      adapterId: adapter.adapterId,
      tabKey: adapter.tabKey,
      courtCode: adapter.courtCode,
      courtName: adapter.courtName,
      documentClass,
      slug,
      caseTitle,
      citation,
      caseNumbers,
      orderSeries,
      bench,
      decisionDate,
      sourcePostingDate,
      academyPublicationDate,
      gazettePublicationDate,
      commencementDate,
      effectiveDate,
      statutes,
      headnote,
      headnotePa,
      headnoteHi,
      fullSummary,
      officialSourceUrl: destCheck.normalizedUrl,
      pdfUrl,
      contentHash,
      canonicalKey,
      revisionNumber,
      isSample,
      affectedLessonSlugs,
      intakeStatus: 'staged_pending_review',
    },
  };
}

export function deduplicateOrQueueIntakeRevision(
  existingItems: readonly NormalizedIntakePayload[],
  incoming: NormalizedIntakePayload
): {
  decision: 'new' | 'duplicate_skipped' | 'revision_queued';
  stagedItem: NormalizedIntakePayload;
} {
  const snapshotIdentity = (value: unknown) => {
    try {
      if (!isRecord(value)) return null;
      const contentHash = value.contentHash;
      const canonicalKey = value.canonicalKey;
      const revisionNumber = value.revisionNumber;
      const intakeId = value.intakeId;
      const slug = value.slug;
      if (!boundedText(contentHash, 256) || !boundedText(canonicalKey, 1024) ||
          !boundedText(intakeId, 256) || !boundedText(slug, 512) ||
          typeof revisionNumber !== 'number' || !Number.isInteger(revisionNumber) ||
          revisionNumber < 1 || revisionNumber > 1000000) {
        return null;
      }
      return {
        contentHash: contentHash as string, canonicalKey: canonicalKey as string,
        revisionNumber: revisionNumber as number, intakeId: intakeId as string,
        slug: slug as string,
      };
    } catch {
      return null;
    }
  };
  if (!Array.isArray(existingItems) || existingItems.length > 10000) {
    throw new RangeError('Malformed intake revision input');
  }
  const incomingIdentity = snapshotIdentity(incoming);
  if (!incomingIdentity) throw new RangeError('Malformed intake revision input');
  const existingIdentities = existingItems.map((item) => {
    const identity = snapshotIdentity(item);
    if (!identity) throw new RangeError('Malformed intake revision input');
    return identity;
  });

  const exactHashMatch = existingIdentities.find((e) => e.contentHash === incomingIdentity.contentHash);
  if (exactHashMatch) {
    return {
      decision: 'duplicate_skipped',
      stagedItem: {
        ...incoming,
        intakeStatus: 'duplicate_skipped',
        supersededIntakeId: exactHashMatch.intakeId,
      },
    };
  }

  const sameIdentity = existingIdentities
    .filter((e) => e.canonicalKey === incomingIdentity.canonicalKey)
    .sort((a, b) => b.revisionNumber - a.revisionNumber)[0];

  if (sameIdentity) {
    return {
      decision: 'revision_queued',
      stagedItem: {
        ...incoming,
        revisionNumber: sameIdentity.revisionNumber + 1,
        slug: sameIdentity.slug,
        intakeStatus: 'revision_queued',
        supersededIntakeId: sameIdentity.intakeId,
      },
    };
  }

  return {
    decision: 'new',
    stagedItem: {
      ...incoming,
      intakeStatus: 'staged_pending_review',
    },
  };
}

/** Synthetic fixtures are immutable shared constants. */
function deepFreezeFixtures<T>(value: T): T {
  if (typeof value === 'object' && value !== null && !Object.isFrozen(value)) {
    for (const nested of Object.values(value as Record<string, unknown>)) deepFreezeFixtures(nested);
    Object.freeze(value);
  }
  return value;
}

export const SYNTHETIC_PHASE08_FIXTURES: readonly RawIntakeEntryInput[] = deepFreezeFixtures([
  {
    adapterId: 'sci-daily-judgments',
    documentClass: 'judgment',
    caseTitle: '[Sample] Bail Safeguards & Grounds of Arrest Under Sec. 47 BNSS (Dry-Run Fixture)',
    citation: '[Sample Citation - Replace via Admin]',
    caseNumbers: ['Crl. Appeal No. 0000/2026 [Sample]'],
    orderSeries: 'SCI-SYN-DRYRUN',
    bench: '[Sample Bench - Replace via Owner Review]',
    decisionDate: '2026-07-15',
    sourcePostingDate: '2026-07-16',
    statutes: ['Sec. 47 BNSS 2023', 'Sec. 480 BNSS 2023', 'Article 22(1) Constitution'],
    headnote:
      '[Sample Preview] Synthetic dry-run fixture verifying Supreme Court adapter normalization, canonical SHA-256 deduplication, and lesson-impact flagging for Arrest & Bail chapters.',
    headnotePa:
      '[ਨਮੂਨਾ ਪੂਰਵ-ਦਰਸ਼ਨ] ਗ੍ਰਿਫ਼ਤਾਰੀ ਦੇ ਅਧਾਰ ਅਤੇ ਜ਼ਮਾਨਤ ਅਭਿਆਸ ਸਬੰਧੀ ਅਜ਼ਮਾਇਸ਼ੀ ਰਿਕਾਰਡ।',
    fullSummary:
      'Synthetic Phase 08 adapter dry-run fixture only. Must remain marked isSample: true until the Sole Owner manually verifies and replaces it with an authentic ruling from https://www.sci.gov.in/.',
    officialSourceUrl: 'https://www.sci.gov.in/judgements-judgement-date/',
    isSample: true,
  },
  {
    adapterId: 'phhc-orders-judgments',
    documentClass: 'daily_order',
    caseTitle: '[Sample] CRM-M Regular Bail & Sec. 52A NDPS Inventory Verification (Dry-Run Fixture)',
    citation: '[Sample Citation - Replace via Admin]',
    caseNumbers: ['CRM-M-00000-2026 [Sample]'],
    orderSeries: 'PHHC-DAILY-DRYRUN',
    bench: '[Sample P&H HC Coram - Replace via Owner Review]',
    decisionDate: '2026-08-05',
    sourcePostingDate: '2026-08-06',
    statutes: ['Sec. 483 BNSS 2023', 'Sec. 52A NDPS Act 1985'],
    headnote:
      '[Sample Preview] Synthetic dry-run daily order verifying P&H High Court CRM-M case-number parsing and NDPS Section 52A lesson flagging.',
    fullSummary:
      'Synthetic Phase 08 P&H High Court dry-run order. Requires Sole-Owner legal verification before any public study propagation.',
    officialSourceUrl: 'https://highcourtchd.gov.in/?trs=judgements',
    isSample: true,
  },
  {
    adapterId: 'egazette-india-notifications',
    documentClass: 'commencement_notification',
    caseTitle: '[Sample] Statutory Commencement Notification Schedule Test Record (Dry-Run Fixture)',
    citation: '[Sample Citation - Replace via Admin]',
    caseNumbers: ['S.O. 0000(E) [Sample]'],
    orderSeries: 'GAZETTE-SYN',
    bench: 'Union Notification Desk [Sample]',
    decisionDate: '2026-06-25',
    gazettePublicationDate: '2026-06-26',
    commencementDate: '2026-07-01',
    effectiveDate: '2026-07-01',
    statutes: ['Sec. 531 BNSS 2023', 'BNS 2023'],
    headnote:
      '[Sample Preview] Demonstrates strict separation between Gazette publication date, statutory commencement date, and effective date without modifying verified law.',
    fullSummary:
      'Synthetic Gazette fixture verifying separated statutory date fields and Sec. 531 BNSS transitional lesson impact detection.',
    officialSourceUrl: 'https://egazette.gov.in/',
    isSample: true,
  },
]);

export function runIntakeDryRun(adapterId: string): {
  ok: boolean;
  adapterId: string;
  lookbackWindow: ReturnType<typeof computeIstLookbackWindow>;
  automationAllowed: boolean;
  stagedFixtures: NormalizedIntakePayload[];
  reason?: string;
} {
  const adapter = typeof adapterId === 'string'
    ? OFFICIAL_COURT_ADAPTERS.find((a) => a.adapterId === adapterId)
    : undefined;
  if (!adapter) {
    return {
      ok: false,
      adapterId: typeof adapterId === 'string' ? adapterId.slice(0, 128) : '',
      lookbackWindow: computeIstLookbackWindow(),
      automationAllowed: false,
      stagedFixtures: [],
      reason: 'Adapter does not exist.',
    };
  }

  const dest = verifyOfficialDestination(adapter.baseUrl);
  if (!dest.ok) {
    return {
      ok: false,
      adapterId: adapter.adapterId,
      lookbackWindow: computeIstLookbackWindow(),
      automationAllowed: false,
      stagedFixtures: [],
      reason: dest.reason,
    };
  }

  const matchingRaw = SYNTHETIC_PHASE08_FIXTURES.filter((f) => f.adapterId === adapterId);
  const rawList =
    matchingRaw.length > 0
      ? matchingRaw
      : [
          {
            ...SYNTHETIC_PHASE08_FIXTURES[0],
            adapterId: adapter.adapterId,
            caseTitle: `[Sample] ${adapter.shortLabel} Synthetic Verification Fixture`,
            officialSourceUrl: adapter.directSearchUrl,
          },
        ];

  const stagedFixtures: NormalizedIntakePayload[] = [];
  for (const raw of rawList) {
    const normalized = normalizeIntakeEntrySync({ ...raw, isSample: true });
    if (normalized.ok) {
      stagedFixtures.push(normalized.item);
    }
  }

  return {
    ok: true,
    adapterId: adapter.adapterId,
    lookbackWindow: computeIstLookbackWindow(new Date(), adapter.lookbackDays),
    automationAllowed: canAutomateSourceAdapter(adapter),
    stagedFixtures,
  };
}

export function evaluateReaderAlertEligibility(
  subscription: ReaderAlertSubscription | null,
  item: Pick<NormalizedIntakePayload, 'tabKey' | 'documentClass' | 'caseTitle' | 'headnote' | 'statutes'>
): { eligible: boolean; matchedReasons: string[] } {
  let optedIn: unknown;
  let courtTabs: unknown;
  let topics: unknown;
  let includeStatutes: unknown;
  let tabKey: unknown;
  let documentClass: unknown;
  let corpus: string;
  try {
    if (!isRecord(subscription) || !isRecord(item)) return { eligible: false, matchedReasons: [] };
    optedIn = subscription.optedIn;
    courtTabs = subscription.courtTabs;
    topics = subscription.topics;
    includeStatutes = subscription.includeStatutes;
    tabKey = item.tabKey;
    documentClass = item.documentClass;
    const caseTitle = item.caseTitle;
    const headnote = item.headnote;
    const statutes = item.statutes;
    if (typeof caseTitle !== 'string' || caseTitle.length > 2000 ||
        typeof headnote !== 'string' || headnote.length > 20000 ||
        !Array.isArray(statutes) || statutes.length > 20 ||
        !statutes.every((v) => typeof v === 'string' && v.length <= 300)) {
      return { eligible: false, matchedReasons: [] };
    }
    corpus = `${caseTitle} ${headnote} ${statutes.join(' ')}`.toLowerCase();
  } catch {
    return { eligible: false, matchedReasons: [] };
  }
  if (optedIn !== true) {
    return { eligible: false, matchedReasons: [] };
  }

  const reasons: string[] = [];
  const validTabs = Array.isArray(courtTabs) && courtTabs.length <= 20
    ? courtTabs.filter((t) => t === 'sci' || t === 'phhc' || t === 'sangrur' || t === 'statutes')
    : [];
  if (typeof tabKey === 'string' && validTabs.includes(tabKey as never)) {
    reasons.push(`Subscribed court desk: ${tabKey}`);
  }

  if (
    includeStatutes === true &&
    (documentClass === 'statutory_amendment' || documentClass === 'commencement_notification')
  ) {
    reasons.push('Subscribed statutory/commencement updates');
  }

  const validTopics = Array.isArray(topics) && topics.length <= 50
    ? topics.filter((t): t is string => typeof t === 'string' && t.length <= 128)
    : [];
  for (const topic of validTopics) {
    if (topic === 'bail-anticipatory' && (corpus.includes('bail') || corpus.includes('480') || corpus.includes('482') || corpus.includes('483'))) {
      reasons.push('Topic: Bail & Anticipatory Bail');
    } else if (topic === 'ndps-52a' && (corpus.includes('ndps') || corpus.includes('52a'))) {
      reasons.push('Topic: NDPS & Sec. 52A');
    } else if (topic === 'bnss-531-transition' && (corpus.includes('531') || corpus.includes('transition'))) {
      reasons.push('Topic: Sec. 531 BNSS Transition');
    } else if (topic === 'ni-act-138' && (corpus.includes('138') || corpus.includes('negotiable'))) {
      reasons.push('Topic: NI Act s. 138');
    } else if (topic === 'superdari-property' && (corpus.includes('superdari') || corpus.includes('supurdari'))) {
      reasons.push('Topic: Superdari');
    } else if (topic === 'sangrur-sunam-practice' && (corpus.includes('sangrur') || corpus.includes('sunam'))) {
      reasons.push('Topic: Sangrur / Sunam');
    }
  }

  return {
    eligible: reasons.length > 0,
    matchedReasons: Array.from(new Set(reasons)),
  };
}

export function compactOptionalFields<T extends Record<string, unknown>>(obj: T): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (!isRecord(obj)) return out;
  let keys: string[];
  try {
    keys = Object.keys(obj);
  } catch {
    return out;
  }
  if (keys.length > 1000) return out;
  for (const key of keys) {
    if (key.length > 256) continue;
    let value: unknown;
    try {
      value = obj[key];
    } catch {
      continue;
    }
    if (value === undefined || value === null) continue;
    if (typeof value === 'string' && value.trim() === '') continue;
    // Define rather than assign so __proto__/constructor keys become plain
    // own properties and can never mutate the result's prototype.
    Object.defineProperty(out, key, {
      value, enumerable: true, writable: true, configurable: true,
    });
  }
  return out;
}

export function intakeItemToJudgmentPayload(
  item: NormalizedIntakePayload,
  authorUid: string,
  options: { publishImmediately?: boolean; academyPublicationDate?: string } = {}
): Record<string, unknown> {
  let f: Record<string, unknown>;
  let publishImmediately: unknown;
  let academyPublicationDate: unknown;
  try {
    if (!isRecord(item) || !isRecord(options)) throw new Error('malformed');
    f = {
      slug: item.slug, caseTitle: item.caseTitle, citation: item.citation,
      courtName: item.courtName, bench: item.bench, decisionDate: item.decisionDate,
      statutes: item.statutes, headnote: item.headnote, headnotePa: item.headnotePa,
      headnoteHi: item.headnoteHi, fullSummary: item.fullSummary, pdfUrl: item.pdfUrl,
      officialSourceUrl: item.officialSourceUrl, documentClass: item.documentClass,
      caseNumbers: item.caseNumbers, orderSeries: item.orderSeries,
      sourcePostingDate: item.sourcePostingDate,
      gazettePublicationDate: item.gazettePublicationDate,
      commencementDate: item.commencementDate, effectiveDate: item.effectiveDate,
      contentHash: item.contentHash, revisionNumber: item.revisionNumber,
      affectedLessonSlugs: item.affectedLessonSlugs, isSample: item.isSample,
    };
    publishImmediately = options.publishImmediately;
    academyPublicationDate = options.academyPublicationDate;
  } catch {
    throw new RangeError('Malformed intake item');
  }
  if (!boundedText(authorUid, 256)) {
    throw new RangeError('Author identity is required');
  }
  const publishDate = academyPublicationDate === undefined || academyPublicationDate === ''
    ? academyDay()
    : academyPublicationDate;
  if (!validCalendarDate(publishDate)) {
    throw new RangeError('Academy publication date must be a valid calendar date');
  }
  const text = (value: unknown, max: number): string | undefined =>
    typeof value === 'string' && value.length <= 100000 ? value.slice(0, max) : undefined;
  const required = (value: unknown, max: number): string => {
    const result = text(value, max);
    if (result === undefined || result.trim().length === 0) {
      throw new RangeError('Malformed intake item');
    }
    return result;
  };
  const stringList = (value: unknown): string[] => {
    if (!Array.isArray(value) || value.length > 50 ||
        !value.every((v) => typeof v === 'string' && v.length <= 1000)) {
      throw new RangeError('Malformed intake item');
    }
    return [...value].slice(0, 10);
  };
  const optionalDate = (value: unknown): string | undefined => {
    if (value === undefined || value === null || value === '') return undefined;
    if (!validCalendarDate(value)) throw new RangeError('Malformed intake item date');
    return value as string;
  };
  const officialCheck = verifyOfficialDestination(f.officialSourceUrl as string);
  if (!officialCheck.ok || !officialCheck.normalizedUrl) {
    throw new RangeError('Official source URL is not an approved official destination');
  }
  let pdfUrl: string | undefined;
  if (f.pdfUrl !== undefined && f.pdfUrl !== null && f.pdfUrl !== '') {
    const pdfCheck = verifyOfficialDestination(f.pdfUrl as string);
    if (!pdfCheck.ok || !pdfCheck.normalizedUrl) {
      throw new RangeError('PDF URL is not an approved official destination');
    }
    pdfUrl = pdfCheck.normalizedUrl;
  }
  if (typeof f.documentClass !== 'string' || !DOCUMENT_CLASSES.has(f.documentClass) ||
      !boundedText(f.contentHash, 256) ||
      typeof f.revisionNumber !== 'number' || !Number.isInteger(f.revisionNumber) ||
      f.revisionNumber < 1 || f.revisionNumber > 1000000 ||
      !validCalendarDate(f.decisionDate)) {
    throw new RangeError('Malformed intake item');
  }
  const raw: Record<string, unknown> = {
    slug: required(f.slug, 140),
    caseTitle: required(f.caseTitle, 240),
    citation: required(f.citation, 160),
    courtName: required(f.courtName, 160),
    bench: required(f.bench, 200),
    decisionDate: f.decisionDate as string,
    statutes: stringList(f.statutes),
    headnote: required(f.headnote, 4000),
    headnotePa: text(f.headnotePa, 4000),
    headnoteHi: text(f.headnoteHi, 4000),
    fullSummary: required(f.fullSummary, 16000),
    pdfUrl,
    officialSourceUrl: officialCheck.normalizedUrl,
    documentClass: f.documentClass,
    caseNumbers: stringList(f.caseNumbers),
    orderSeries: text(f.orderSeries, 80),
    sourcePostingDate: optionalDate(f.sourcePostingDate),
    academyPublicationDate: publishDate as string,
    gazettePublicationDate: optionalDate(f.gazettePublicationDate),
    commencementDate: optionalDate(f.commencementDate),
    effectiveDate: optionalDate(f.effectiveDate),
    contentHash: f.contentHash as string,
    revisionNumber: f.revisionNumber as number,
    affectedLessonSlugs: stringList(f.affectedLessonSlugs),
    // Only an exact boolean true may publish; truthy declarations stay draft.
    status: publishImmediately === true ? 'published' : 'draft',
    isSample: Boolean(f.isSample),
    authorUid,
  };
  return compactOptionalFields(raw);
}
