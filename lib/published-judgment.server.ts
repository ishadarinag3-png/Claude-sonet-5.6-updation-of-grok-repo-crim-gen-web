import firebaseConfig from '@/firebase-applet-config.json';

const QUERY_URL = `https://firestore.googleapis.com/v1/projects/${firebaseConfig.projectId}/databases/${firebaseConfig.firestoreDatabaseId}/documents:runQuery?key=${firebaseConfig.apiKey}`;

const equals = (fieldPath: string, stringValue: string) => ({
  fieldFilter: { field: { fieldPath }, op: 'EQUAL', value: { stringValue } },
});

export async function isPublishedJudgmentSlug(slug: string): Promise<boolean> {
  // Same shape that firestore.rules requires of a stored slug.
  if (!/^[a-z0-9-]{3,140}$/.test(slug)) return false;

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
  if (!res.ok) throw new Error(`Judgment lookup failed with HTTP ${res.status}.`);
  const rows = (await res.json()) as { document?: unknown }[];
  return rows.some((row) => row.document);
}
