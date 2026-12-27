import firebaseConfig from '@/firebase-applet-config.json';

const QUERY_URL = `https://firestore.googleapis.com/v1/projects/${firebaseConfig.projectId}/databases/${firebaseConfig.firestoreDatabaseId}/documents:runQuery?key=${firebaseConfig.apiKey}`;

const equals = (fieldPath: string, stringValue: string) => ({
  fieldFilter: { field: { fieldPath }, op: 'EQUAL', value: { stringValue } },
});

/**
 * True only when Firestore positively returns a published judgment with
 * this slug. Every other outcome — malformed slug, network failure,
 * timeout, non-2xx response, malformed payload — fails closed to false
 * so the caller renders a real 404 (notFound()) instead of an error
 * boundary or a soft-404 under backend failure (audit P1, 2026-12-27).
 * A legitimately published slug can therefore 404 while Firestore is
 * unreachable; that is the deliberate fail-closed trade-off, and the
 * bundled archive records never depend on this lookup.
 */
export async function isPublishedJudgmentSlug(slug: string): Promise<boolean> {
  // Same shape that firestore.rules requires of a stored slug.
  if (typeof slug !== 'string' || !/^[a-z0-9-]{3,140}$/.test(slug)) return false;

  try {
    const res = await fetch(QUERY_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      cache: 'no-store',
      signal: AbortSignal.timeout(8000),
      body: JSON.stringify({
        structuredQuery: {
          from: [{ collectionId: 'judgments' }],
          where: { compositeFilter: { op: 'AND', filters: [equals('slug', slug), equals('status', 'published')] } },
          limit: 1,
        },
      }),
    });
    if (!res.ok) return false;
    const rows: unknown = await res.json();
    if (!Array.isArray(rows)) return false;
    return rows.some(
      (row) =>
        typeof row === 'object' &&
        row !== null &&
        typeof (row as { document?: unknown }).document === 'object' &&
        (row as { document?: unknown }).document !== null
    );
  } catch {
    return false;
  }
}
