export type PracticeRecord = {
  id: string;
  title: string;
  text: string;
  source: string;
  version: string;
  public: boolean;
  approved: boolean;
  withdrawn: boolean;
  private?: boolean;
};

/** Example prices are illustrative only; frozen so they cannot be inflated by mutation. */
export const PRODUCT_IDEAS = Object.freeze([
  Object.freeze({ id: 'practice-pack', title: 'Practice packs', pa: 'ਅਭਿਆਸ ਪੈਕ', hi: 'अभ्यास पैक', examplePrice: '₹149 / pack', value: 'Reviewed learning exercises and original checklists.' }),
  Object.freeze({ id: 'advocate-studio', title: 'Advocate research studio', pa: 'ਵਕੀਲ ਖੋਜ ਸਟੂਡੀਓ', hi: 'अधिवक्ता शोध स्टूडियो', examplePrice: '₹299 / month', value: 'Verified research workspace and indexed hearing compilations.' }),
  Object.freeze({ id: 'chamber-studio', title: 'Chamber workspace', pa: 'ਚੈਂਬਰ ਵਰਕਸਪੇਸ', hi: 'चैंबर कार्यक्षेत्र', examplePrice: '₹999 / month', value: 'Proposed team research with isolated, permission-controlled workspaces.' }),
] as const);

const FIXTURE_IDS = new Map(Array.from({ length: 6 }, (_, i) => [`DEMO-R${i + 1}`, `SIM37-C${i + 1}`]));

type FixtureSnapshot = {
  id: string; title: string; text: string; source: string; version: string;
};

/**
 * Snapshot-once fixture validation: every field is read exactly once into
 * plain values, so flipping/throwing getters cannot pass the check with one
 * value and enter a pack with another. Flags must be exact booleans —
 * truthy strings/numbers fail closed, including `private`.
 */
function snapshotFixture(record: unknown): FixtureSnapshot | null {
  try {
    if (!record || typeof record !== 'object' || Array.isArray(record)) return null;
    const r = record as PracticeRecord;
    const id = r.id;
    const source = r.source;
    const version = r.version;
    const isPublic = r.public;
    const approved = r.approved;
    const withdrawn = r.withdrawn;
    const isPrivate = r.private;
    const title = r.title;
    const text = r.text;
    if (typeof id !== 'string' || typeof source !== 'string') return null;
    if (FIXTURE_IDS.get(id) !== source) return null;
    if (version !== '2026-12-18-demo-v1') return null;
    if (isPublic !== true || approved !== true || withdrawn !== false) return null;
    if (isPrivate !== undefined && isPrivate !== false) return null;
    if (typeof title !== 'string' || title.trim().length === 0 || title.length > 500) return null;
    if (typeof text !== 'string' || text.length > 20000 || !text.startsWith('Fictional practice record.')) return null;
    return { id, title, text, source, version };
  } catch {
    return null;
  }
}

export function isPackFixture(record: PracticeRecord): boolean {
  return snapshotFixture(record) !== null;
}

export function buildPracticePack(records: readonly PracticeRecord[], ids: readonly string[]) {
  try {
    if (!Array.isArray(records) || records.length > 10000) return null;
    if (!Array.isArray(ids) || ids.length === 0 || ids.length > 6) return null;
    const wanted: string[] = [];
    for (const id of ids) {
      if (typeof id !== 'string' || wanted.includes(id)) return null;
      wanted.push(id);
    }
    // One pass: snapshot each matching record once; duplicates fail closed.
    const found = new Map<string, FixtureSnapshot>();
    for (const record of records) {
      let recordId: unknown;
      try {
        recordId = (record as PracticeRecord | null)?.id;
      } catch {
        return null;
      }
      if (typeof recordId !== 'string' || !wanted.includes(recordId)) continue;
      if (found.has(recordId)) return null;
      const snapshot = snapshotFixture(record);
      if (!snapshot || snapshot.id !== recordId) return null;
      found.set(recordId, snapshot);
    }
    const selected: FixtureSnapshot[] = [];
    for (const id of wanted) {
      const snapshot = found.get(id);
      if (!snapshot) return null;
      selected.push(snapshot);
    }
    const entries = selected.map((record, i) => ({
      number: i + 1, id: record.id, title: record.title, text: record.text,
      source: record.source, version: record.version,
    }));
    const index = entries.map(entry => `${entry.number}. ${entry.title} [${entry.id}]`).join('\n');
    const content = entries.map(entry =>
      `${entry.number}. ${entry.title}\n${entry.text}\nFixture: ${entry.id} · ${entry.source} · ${entry.version}`
    ).join('\n\n');
    return {
      entries,
      text: `CRIMINAL LAW PRACTICE ACADEMY\nFICTIONAL TRAINING COMPILATION — NOT FOR COURT FILING\nNo real judgments or client materials.\n\nINDEX\n${index}\n\nRECORDS\n${content}\n`,
    };
  } catch {
    return null;
  }
}

export function moveEntry(ids: readonly string[], id: string, direction: -1 | 1): string[] {
  if (!Array.isArray(ids)) return [];
  const next = [...ids];
  if (typeof id !== 'string' || (direction !== -1 && direction !== 1)) return next;
  const index = next.indexOf(id);
  const target = index + direction;
  if (index < 0 || target < 0 || target >= next.length) return next;
  [next[index], next[target]] = [next[target], next[index]];
  return next;
}
